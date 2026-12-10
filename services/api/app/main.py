"""Minimal FastAPI placeholder for Phase 1 monorepo scaffolding."""

from fastapi import FastAPI

from app.core.config import get_settings

settings = get_settings()

app = FastAPI(
    title="Team-RAG API",
    version="0.1.0",
    description="Permission-Aware CRAG & Hybrid GraphRAG API Gateway",
)


@app.get("/health", tags=["system"])
async def health() -> dict[str, str]:
    """Liveness probe used by Phase 1 scaffolding and container checks."""
    return {"status": "ok", "environment": settings.environment}
