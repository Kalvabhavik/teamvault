"""Real-time SSE notifications endpoint backed by Redis Pub/Sub."""

from __future__ import annotations

import json
import time
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse

from app.dependencies import ServiceContainer, get_container, get_current_user_sse

router = APIRouter(prefix="/api/v1/notifications", tags=["notifications"])


def _format_sse(event: str, data: dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


@router.get("/stream", status_code=200)
async def notifications_stream(
    request: Request,
    current_user: dict[str, Any] = Depends(get_current_user_sse),
    container: ServiceContainer = Depends(get_container),
) -> StreamingResponse:
    """Stream real-time access request and document status events for the current user."""
    user_id = current_user["id"]

    async def event_generator() -> AsyncIterator[str]:
        last_heartbeat = time.monotonic()

        async for event_type, data in container.redis.subscribe_notifications(user_id=user_id):
            if await request.is_disconnected():
                break
            if event_type == "__subscribed__":
                yield _format_sse("connected", {"user_id": str(user_id)})
                continue
            if event_type == "__idle__":
                now_mono = time.monotonic()
                if now_mono - last_heartbeat >= 15.0:
                    last_heartbeat = now_mono
                    yield _format_sse(
                        "heartbeat",
                        {"ts": datetime.now(UTC).isoformat().replace("+00:00", "Z")},
                    )
                continue
            yield _format_sse(event_type, data)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream; charset=utf-8",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
