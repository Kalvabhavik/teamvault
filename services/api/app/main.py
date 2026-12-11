"""FastAPI Gateway entrypoint for TeamVault."""

from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from opentelemetry import trace

from app.core.config import Settings, get_settings
from app.core.errors import register_exception_handlers
from app.core.rate_limit import SlidingWindowRateLimiter
from app.core.scale_guards import LLMConcurrencyLimiter, PermissionAndQueryCache
from app.core.telemetry import LangfuseTracker, correlation_id_var, init_telemetry
from app.dependencies import ServiceContainer
from app.routers import (
    access_requests,
    auth,
    conversations,
    documents,
    feed,
    mcp,
    notifications,
    qa,
    teams,
)
from app.stores.minio_store import MinIOStore
from app.stores.neo4j_store import Neo4jStore
from app.stores.openfga import OpenFGAStore
from app.stores.postgres import PostgresStore
from app.stores.qdrant_store import QdrantStore
from app.stores.redis_store import RedisStore


def build_production_container(settings: Settings) -> ServiceContainer:
    """Instantiate production store clients wired to configured infrastructure."""
    redis_store = RedisStore(settings.redis_url)
    return ServiceContainer(
        settings=settings,
        postgres=PostgresStore(settings.database_url),
        openfga=OpenFGAStore(settings),
        qdrant=QdrantStore(settings),
        neo4j=Neo4jStore(settings),
        minio=MinIOStore(settings),
        redis=redis_store,
        rate_limiter=SlidingWindowRateLimiter(backend=redis_store),
        langfuse=LangfuseTracker(settings),
        perm_cache=PermissionAndQueryCache(redis_store=redis_store),
        llm_limiter=LLMConcurrencyLimiter(max_concurrent=64),
    )


def create_app(
    *,
    settings: Settings | None = None,
    container: ServiceContainer | None = None,
) -> FastAPI:
    """Create and configure the TeamVault FastAPI application."""
    resolved_settings = settings or get_settings()
    init_telemetry(resolved_settings)

    @asynccontextmanager
    async def lifespan(fastapi_app: FastAPI) -> AsyncIterator[None]:
        if container is not None:
            fastapi_app.state.container = container
            yield
            return

        prod_container = build_production_container(resolved_settings)
        await prod_container.postgres.open()  # type: ignore[attr-defined]
        await prod_container.openfga.open()  # type: ignore[attr-defined]
        await prod_container.qdrant.open()  # type: ignore[attr-defined]
        await prod_container.neo4j.open()  # type: ignore[attr-defined]
        await prod_container.redis.open()  # type: ignore[attr-defined]
        fastapi_app.state.container = prod_container
        try:
            yield
        finally:
            await prod_container.redis.close()  # type: ignore[attr-defined]
            await prod_container.neo4j.close()  # type: ignore[attr-defined]
            await prod_container.qdrant.close()  # type: ignore[attr-defined]
            await prod_container.openfga.close()  # type: ignore[attr-defined]
            await prod_container.postgres.close()  # type: ignore[attr-defined]

    fastapi_app = FastAPI(
        title="TeamVault API",
        version="1.0.0",
        description="Permission-Aware CRAG & Hybrid GraphRAG API Gateway",
        lifespan=lifespan,
    )

    if container is not None:
        fastapi_app.state.container = container

    origins = [
        o.strip() for o in resolved_settings.cors_origins.split(",") if o.strip()
    ]
    fastapi_app.add_middleware(
        CORSMiddleware,
        allow_origins=origins or ["http://localhost:3000"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @fastapi_app.middleware("http")
    async def correlation_and_otel_middleware(request: Request, call_next) -> Response:  # type: ignore[no-untyped-def]
        corr_id = (
            request.headers.get("X-Correlation-ID")
            or request.headers.get("X-Request-ID")
            or str(uuid.uuid4())
        )
        token = correlation_id_var.set(corr_id)
        tracer = trace.get_tracer("teamvault.http")
        with tracer.start_as_current_span(f"{request.method} {request.url.path}") as span:
            span.set_attribute("http.correlation_id", corr_id)
            span.set_attribute("http.method", request.method)
            span.set_attribute("http.path", request.url.path)
            try:
                response: Response = await call_next(request)
                response.headers["X-Correlation-ID"] = corr_id
                span.set_attribute("http.status_code", response.status_code)
                return response
            finally:
                correlation_id_var.reset(token)

    register_exception_handlers(fastapi_app)

    fastapi_app.include_router(auth.router)
    fastapi_app.include_router(teams.router)
    fastapi_app.include_router(documents.router)
    fastapi_app.include_router(qa.router)
    fastapi_app.include_router(access_requests.router)
    fastapi_app.include_router(notifications.router)
    fastapi_app.include_router(feed.router)
    fastapi_app.include_router(conversations.router)
    fastapi_app.include_router(mcp.router)

    @fastapi_app.get("/health", tags=["system"])
    async def health() -> dict[str, str]:
        """Liveness probe used by Phase 1 scaffolding and container checks."""
        return {"status": "ok", "environment": resolved_settings.environment}

    return fastapi_app


app = create_app()
