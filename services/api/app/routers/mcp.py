"""Streamable HTTP MCP endpoint (`/mcp`) for Claude, ChatGPT/OpenAI, and Cursor."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Header, Query, Request, Response
from fastapi.responses import JSONResponse, StreamingResponse

from app.dependencies import (
    ServiceContainer,
    _extract_bearer_token,
    _resolve_user_from_token,
    get_container,
)
from app.mcp_server import (
    MCP_PROTOCOL_VERSION,
    MCP_SERVER_INFO,
    TOOL_DEFINITIONS,
    handle_mcp_jsonrpc,
)

router = APIRouter(tags=["mcp"])


async def _resolve_optional_mcp_user(
    authorization: str | None,
    token: str | None,
    container: ServiceContainer,
) -> dict[str, Any] | None:
    jwt_token = _extract_bearer_token(authorization) if authorization else token
    if not jwt_token:
        return None
    return await _resolve_user_from_token(jwt_token, container)


@router.get("/mcp")
async def mcp_discovery_or_sse(request: Request) -> Response:
    """Return MCP Streamable HTTP discovery info or lightweight SSE keepalive."""
    accept = request.headers.get("accept", "")
    if "text/event-stream" in accept:
        async def _sse_init():  # type: ignore[no-untyped-def]
            yield "event: endpoint\ndata: /mcp\n\n"

        return StreamingResponse(_sse_init(), media_type="text/event-stream")

    return JSONResponse(
        status_code=200,
        content={
            "server": MCP_SERVER_INFO,
            "protocolVersion": MCP_PROTOCOL_VERSION,
            "transport": "streamable-http",
            "auth": "Bearer JWT (from /api/v1/auth/login)",
            "tools": [t["name"] for t in TOOL_DEFINITIONS],
        },
    )


@router.delete("/mcp", status_code=204)
async def mcp_close_session() -> Response:
    """Stateless Streamable HTTP session termination."""
    return Response(status_code=204)


@router.post("/mcp")
async def mcp_jsonrpc_endpoint(
    request: Request,
    authorization: str | None = Header(default=None),
    token: str | None = Query(default=None),
    container: ServiceContainer = Depends(get_container),
) -> Response:
    """Handle JSON-RPC 2.0 MCP calls over Streamable HTTP."""
    current_user = await _resolve_optional_mcp_user(authorization, token, container)
    body = await request.json()

    if isinstance(body, list):
        responses: list[dict[str, Any]] = []
        status = 200
        for item in body:
            item_status, res = await handle_mcp_jsonrpc(
                item, current_user=current_user, container=container
            )
            if item_status == 401:
                status = 401
            if res is not None:
                responses.append(res)
        if not responses:
            return Response(status_code=202)
        headers = {"WWW-Authenticate": 'Bearer realm="teamvault"'} if status == 401 else {}
        return JSONResponse(status_code=status, content=responses, headers=headers)

    status, res = await handle_mcp_jsonrpc(
        body, current_user=current_user, container=container
    )
    if res is None:
        return Response(status_code=202)
    headers = {"WWW-Authenticate": 'Bearer realm="teamvault"'} if status == 401 else {}
    return JSONResponse(status_code=status, content=res, headers=headers)
