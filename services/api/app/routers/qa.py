"""Q&A SSE streaming endpoint backed by OpenFGA PEP, CRAG, and Hybrid GraphRAG."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Any

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse

from app.dependencies import ServiceContainer, get_container, get_current_user
from app.schemas.qa import QAQueryRequest
from app.services.pep import PolicyEnforcementPoint
from app.services.qa_pipeline import run_qa_sse_pipeline

router = APIRouter(prefix="/api/v1/qa", tags=["qa"])


def _format_sse(event: str, payload: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(payload, default=str)}\n\n"


@router.post("/query", status_code=200)
async def qa_query(
    body: QAQueryRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> StreamingResponse:
    """Execute permission-aware CRAG + GraphRAG query and stream SSE lifecycle events."""
    # Enforce Redis sliding-window rate limit before streaming
    await container.rate_limiter.enforce(
        key=f"ratelimit:qa:{current_user['id']}",
        limit=container.settings.rate_limit_qa_requests,
        window_seconds=container.settings.rate_limit_qa_window_seconds,
    )

    # Enforce active team membership before streaming
    pep = PolicyEnforcementPoint(postgres=container.postgres, openfga=container.openfga)
    await pep.require_team_member(team_id=body.team_id, user_id=current_user["id"])

    async def sse_stream() -> AsyncIterator[str]:
        async for event_name, payload in run_qa_sse_pipeline(
            request_body=body,
            user=current_user,
            container=container,
        ):
            yield _format_sse(event_name, payload)

    return StreamingResponse(
        sse_stream(),
        media_type="text/event-stream; charset=utf-8",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
