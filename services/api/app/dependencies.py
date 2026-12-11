"""Dependency container and FastAPI Depends helpers."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any
from uuid import UUID

from fastapi import Depends, Header, Query, Request

from app.core.config import Settings
from app.core.errors import AppError, ErrorCode
from app.core.rate_limit import SlidingWindowRateLimiter
from app.core.scale_guards import LLMConcurrencyLimiter, PermissionAndQueryCache
from app.core.security import decode_access_token
from app.core.telemetry import LangfuseTracker
from app.stores.protocols import (
    MinIOStoreProtocol,
    Neo4jStoreProtocol,
    OpenFGAStoreProtocol,
    PostgresStoreProtocol,
    QdrantStoreProtocol,
    RedisStoreProtocol,
)


@dataclass
class ServiceContainer:
    """Holds initialized store clients and shared services on app.state."""

    settings: Settings
    postgres: PostgresStoreProtocol
    openfga: OpenFGAStoreProtocol
    qdrant: QdrantStoreProtocol
    neo4j: Neo4jStoreProtocol
    minio: MinIOStoreProtocol
    redis: RedisStoreProtocol
    rate_limiter: SlidingWindowRateLimiter
    langfuse: LangfuseTracker
    perm_cache: PermissionAndQueryCache = field(default_factory=PermissionAndQueryCache)
    llm_limiter: LLMConcurrencyLimiter = field(default_factory=LLMConcurrencyLimiter)


def get_container(request: Request) -> ServiceContainer:
    """Retrieve the active ServiceContainer from FastAPI app state."""
    container: ServiceContainer | None = getattr(request.app.state, "container", None)
    if container is None:
        raise RuntimeError("ServiceContainer has not been initialized on app.state.")
    return container


def get_app_settings(container: ServiceContainer = Depends(get_container)) -> Settings:
    return container.settings


def _extract_bearer_token(authorization: str | None) -> str | None:
    if not authorization:
        return None
    parts = authorization.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise AppError(
            status_code=401,
            code=ErrorCode.UNAUTHORIZED,
            message="Invalid Authorization header format. Expected Bearer token.",
        )
    return parts[1].strip()


async def get_current_user(
    authorization: str | None = Header(default=None),
    container: ServiceContainer = Depends(get_container),
) -> dict[str, Any]:
    """Authenticate caller via Bearer JWT and load fresh user row from Postgres."""
    token = _extract_bearer_token(authorization)
    if token is None:
        raise AppError(
            status_code=401,
            code=ErrorCode.UNAUTHORIZED,
            message="Missing authentication token.",
        )
    return await _resolve_user_from_token(token, container)


async def get_current_user_sse(
    authorization: str | None = Header(default=None),
    token: str | None = Query(default=None),
    container: ServiceContainer = Depends(get_container),
) -> dict[str, Any]:
    """Authenticate SSE caller via Authorization header OR `?token=<jwt>` query param."""
    jwt_token = _extract_bearer_token(authorization) if authorization else token
    if not jwt_token:
        raise AppError(
            status_code=401,
            code=ErrorCode.UNAUTHORIZED,
            message="Missing authentication token.",
        )
    return await _resolve_user_from_token(jwt_token, container)


async def _resolve_user_from_token(token: str, container: ServiceContainer) -> dict[str, Any]:
    payload = decode_access_token(token, container.settings)
    try:
        user_id = UUID(str(payload["sub"]))
    except ValueError as exc:
        raise AppError(
            status_code=401,
            code=ErrorCode.UNAUTHORIZED,
            message="Invalid user identifier in token.",
        ) from exc

    user = await container.postgres.get_user_by_id(user_id)
    if user is None:
        raise AppError(
            status_code=401,
            code=ErrorCode.UNAUTHORIZED,
            message="Authenticated user account no longer exists.",
        )
    return user
