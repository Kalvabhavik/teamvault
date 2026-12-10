"""Pytest fixtures providing a FastAPI TestClient/AsyncClient wired with Fake stores."""

from __future__ import annotations

from collections.abc import AsyncIterator

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.config import Settings
from app.core.rate_limit import SlidingWindowRateLimiter
from app.core.telemetry import LangfuseTracker
from app.dependencies import ServiceContainer
from app.main import create_app
from tests.fakes import (
    FakeMinIOStore,
    FakeNeo4jStore,
    FakeOpenFGAStore,
    FakePostgresStore,
    FakeQdrantStore,
    FakeRedisStore,
)


@pytest.fixture
def test_settings() -> Settings:
    return Settings(
        environment="test",
        jwt_secret_key="test-secret-key-at-least-32-bytes-long",
        qdrant_dense_dim=1536,
        discovery_score_threshold=0.15,
        crag_pass_threshold=0.35,
        crag_ambiguous_threshold=0.18,
        rate_limit_qa_requests=30,
        rate_limit_qa_window_seconds=60,
    )


@pytest.fixture
def container(test_settings: Settings) -> ServiceContainer:
    redis = FakeRedisStore()
    return ServiceContainer(
        settings=test_settings,
        postgres=FakePostgresStore(),
        openfga=FakeOpenFGAStore(),
        qdrant=FakeQdrantStore(),
        neo4j=FakeNeo4jStore(),
        minio=FakeMinIOStore(),
        redis=redis,
        rate_limiter=SlidingWindowRateLimiter(backend=redis),
        langfuse=LangfuseTracker(test_settings),
    )


@pytest.fixture
async def client(
    test_settings: Settings, container: ServiceContainer
) -> AsyncIterator[AsyncClient]:
    app = create_app(settings=test_settings, container=container)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as ac:
        yield ac
