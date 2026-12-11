"""Zero-leakage TeamVault MCP (Model Context Protocol) JSON-RPC 2.0 engine.

Exposes PEP-enforced TeamVault tools so external assistants (Claude Desktop,
ChatGPT / OpenAI MCP Connectors, Cursor, etc.) operate under the exact same
OpenFGA document permissions as the TeamVault web UI.
"""

from __future__ import annotations

import json
import logging
from typing import Any
from uuid import UUID

from fastapi import Response

from app.core.errors import AppError
from app.dependencies import ServiceContainer
from app.routers.access_requests import create_access_request, get_inbox, get_sent
from app.routers.documents import list_documents
from app.routers.feed import adopt_feed_post_document, list_feed_posts
from app.routers.teams import list_teams
from app.schemas.access_requests import CreateAccessRequest
from app.schemas.conversations import ChatHistoryTurn
from app.schemas.feed import AdoptFeedPostRequest
from app.schemas.qa import QAQueryRequest
from app.services.qa_pipeline import run_qa_sse_pipeline

logger = logging.getLogger("teamvault.mcp")

MCP_PROTOCOL_VERSION = "2025-03-26"
MCP_SERVER_INFO = {"name": "teamvault-mcp", "version": "1.0.0"}

TOOL_DEFINITIONS: list[dict[str, Any]] = [
    {
        "name": "teamvault_list_teams",
        "description": "List all TeamVault workspaces/teams the authenticated user belongs to.",
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
    },
    {
        "name": "teamvault_list_documents",
        "description": (
            "List authorized public/owned documents and discoverable locked document "
            "metadata inside a team. Never returns locked private chunk content."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "team_id": {
                    "type": "string",
                    "description": "Optional Team UUID. Defaults to the caller's first team.",
                },
                "visibility": {
                    "type": "string",
                    "enum": ["public", "private"],
                },
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "teamvault_ask",
        "description": (
            "Ask a grounded question across a team's authorized documents using TeamVault "
            "(OpenFGA Policy Enforcement Point + Hybrid Qdrant + GraphRAG + CRAG + Groq). "
            "Returns cited answers for unlocked docs and metadata-only locked_documents "
            "records for private docs without ever leaking restricted text."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": "The question to answer from team documents.",
                },
                "team_id": {
                    "type": "string",
                    "description": "Optional Team UUID. Defaults to the caller's first team.",
                },
                "history": {
                    "type": "array",
                    "description": "Optional recent conversation turns for multi-turn context.",
                    "items": {
                        "type": "object",
                        "properties": {
                            "role": {"type": "string", "enum": ["user", "assistant"]},
                            "content": {"type": "string"},
                        },
                        "required": ["role", "content"],
                    },
                },
            },
            "required": ["query"],
            "additionalProperties": False,
        },
    },
    {
        "name": "teamvault_request_access",
        "description": (
            "Request temporary or permanent read permission from a private document's owner "
            "when `teamvault_ask` reports a locked private document."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "doc_id": {"type": "string", "description": "Target locked Document UUID."},
                "reason": {
                    "type": "string",
                    "description": "Short explanation for the document owner.",
                },
            },
            "required": ["doc_id"],
            "additionalProperties": False,
        },
    },
    {
        "name": "teamvault_list_access_requests",
        "description": "List incoming owner approval requests or outgoing requests for the user.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "box": {
                    "type": "string",
                    "enum": ["inbox", "outgoing"],
                    "description": "Defaults to 'outgoing'.",
                },
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "teamvault_list_feed",
        "description": "Browse cross-team and team-only Innovation Feed research posts.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "team_id": {
                    "type": "string",
                    "description": "Optional Team UUID. Defaults to caller's first team.",
                },
                "scope": {
                    "type": "string",
                    "enum": ["all", "cross_team", "team_only"],
                },
                "search": {"type": "string"},
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "teamvault_adopt_feed_post",
        "description": (
            "Adopt an Innovation Feed post's public document into the caller's target team "
            "Vector DB and Knowledge Graph so it becomes searchable in team Q&A."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "post_id": {"type": "string", "description": "Innovation Feed post UUID."},
                "target_team_id": {
                    "type": "string",
                    "description": "Optional target Team UUID. Defaults to caller's first team.",
                },
                "visibility": {
                    "type": "string",
                    "enum": ["public", "private"],
                },
            },
            "required": ["post_id"],
            "additionalProperties": False,
        },
    },
]


async def _resolve_default_team_id(
    team_id_raw: str | None, *, user_id: UUID, container: ServiceContainer
) -> UUID:
    if team_id_raw:
        return UUID(str(team_id_raw))
    rows = await container.postgres.list_user_teams(user_id)
    if not rows:
        raise ValueError("Caller does not belong to any team yet.")
    return UUID(str(rows[0]["id"]))


def _format_qa_markdown(payload: dict[str, Any]) -> str:
    lines: list[str] = [payload["answer"].strip() or "No answer synthesized."]
    citations = payload.get("citations") or []
    if citations:
        lines.append("\n### Citations")
        for idx, c in enumerate(citations, start=1):
            lines.append(
                f"- [{idx}] **{c['title']}** (p.{c['page_number']}, {c['section_title']}): "
                f"{str(c['snippet'])[:180].strip()}"
            )
    locked = payload.get("locked_documents") or []
    if locked:
        lines.append("\n### Locked Private Documents (Access Required)")
        for item in locked:
            lines.append(
                f"- **{item['title']}** (`doc_id={item['doc_id']}`, owner: {item['owner_name']}, "
                f"status: {item['request_status']}) — use `teamvault_request_access` to request access."
            )
    return "\n".join(lines)


async def execute_mcp_tool(
    *,
    name: str,
    arguments: dict[str, Any],
    current_user: dict[str, Any],
    container: ServiceContainer,
) -> tuple[str, dict[str, Any]]:
    """Execute one PEP-enforced TeamVault tool and return `(markdown_text, structured_json)`."""
    user_id = UUID(str(current_user["id"]))

    if name == "teamvault_list_teams":
        resp = await list_teams(current_user=current_user, container=container)
        data = resp.model_dump(mode="json")
        summary = "\n".join(
            f"- **{t['name']}** (`team_id={t['id']}`, role={t['role']})"
            for t in data["teams"]
        ) or "No teams found."
        return summary, data

    if name == "teamvault_list_documents":
        team_id = await _resolve_default_team_id(
            arguments.get("team_id"), user_id=user_id, container=container
        )
        vis = arguments.get("visibility")
        resp = await list_documents(
            team_id=team_id,
            visibility=vis,
            status=None,
            limit=50,
            offset=0,
            current_user=current_user,
            container=container,
        )
        data = resp.model_dump(mode="json")
        summary = "\n".join(
            f"- **{d['title']}** (`doc_id={d['id']}`, {d['visibility']}, status={d['status']}, locked={d['locked']})"
            for d in data["documents"]
        ) or "No documents found in this team."
        return summary, data

    if name == "teamvault_ask":
        query = str(arguments.get("query") or "").strip()
        if not query:
            raise ValueError("`query` is required.")
        team_id = await _resolve_default_team_id(
            arguments.get("team_id"), user_id=user_id, container=container
        )
        await container.rate_limiter.enforce(
            key=f"qa:{current_user['id']}",
            limit=container.settings.rate_limit_qa_requests,
            window_seconds=container.settings.rate_limit_qa_window_seconds,
        )
        raw_history = arguments.get("history") or []
        history = [
            ChatHistoryTurn(role=h["role"], content=str(h["content"]))
            for h in raw_history[-8:]
            if isinstance(h, dict) and h.get("role") in {"user", "assistant"} and h.get("content")
        ]
        req = QAQueryRequest(
            team_id=team_id,
            query=query,
            top_k=8,
            include_graph=True,
            history=history,
        )

        tokens: list[str] = []
        citations: list[dict[str, Any]] = []
        locked_documents: list[dict[str, Any]] = []
        crag_meta: dict[str, Any] | None = None
        async for event_name, payload in run_qa_sse_pipeline(
            request_body=req, user=current_user, container=container
        ):
            if event_name == "token":
                tokens.append(str(payload.get("text") or ""))
            elif event_name == "citations":
                citations = list(payload.get("citations") or [])
            elif event_name == "locked_documents":
                locked_documents = list(payload.get("locked_documents") or [])
            elif event_name == "crag_meta":
                crag_meta = payload
            elif event_name == "error":
                raise RuntimeError(str(payload.get("message") or "Q&A pipeline failed."))

        result = {
            "team_id": str(team_id),
            "query": query,
            "answer": "".join(tokens).strip(),
            "citations": citations,
            "locked_documents": locked_documents,
            "crag_meta": crag_meta,
        }
        return _format_qa_markdown(result), result

    if name == "teamvault_request_access":
        doc_id = UUID(str(arguments["doc_id"]))
        reason = arguments.get("reason")
        body = CreateAccessRequest(
            doc_id=doc_id,
            reason=str(reason).strip() if reason else "Requested via MCP Assistant",
        )
        resp = await create_access_request(
            body=body,
            response=Response(),
            current_user=current_user,
            container=container,
        )
        data = resp.model_dump(mode="json")
        summary_msg = (
            f"Access request `{data['id']}` submitted for **{data['doc_title']}** "
            f"(status: `{data['status']}`). Re-run `teamvault_ask` once approved."
        )
        return summary_msg, data

    if name == "teamvault_list_access_requests":
        box = str(arguments.get("box") or "outgoing")
        if box == "inbox":
            resp = await get_inbox(
                team_id=None, status=None, current_user=current_user, container=container
            )
        else:
            resp = await get_sent(
                team_id=None, status=None, current_user=current_user, container=container
            )
        data = resp.model_dump(mode="json")
        summary = "\n".join(
            f"- `{r['id']}` **{r['doc_title']}** — {r['status']} (requester: {r['requester_name']})"
            for r in data["requests"]
        ) or f"No {box} access requests."
        return summary, data

    if name == "teamvault_list_feed":
        team_id = await _resolve_default_team_id(
            arguments.get("team_id"), user_id=user_id, container=container
        )
        resp = await list_feed_posts(
            team_id=team_id,
            scope=arguments.get("scope") or "all",
            tag=None,
            search=arguments.get("search"),
            limit=20,
            offset=0,
            current_user=current_user,
            container=container,
        )
        data = resp.model_dump(mode="json")
        summary = "\n".join(
            f"- **{p['title']}** (`post_id={p['id']}`, by {p['author_name']} in {p['team_name']}, "
            f"likes={p['like_count']}, adoptions={p['adoption_count']})"
            for p in data["posts"]
        ) or "No Innovation Feed posts found."
        return summary, data

    if name == "teamvault_adopt_feed_post":
        post_id = UUID(str(arguments["post_id"]))
        target_team_id = await _resolve_default_team_id(
            arguments.get("target_team_id"), user_id=user_id, container=container
        )
        vis = arguments.get("visibility") or "public"
        resp = await adopt_feed_post_document(
            id=post_id,
            body=AdoptFeedPostRequest(target_team_id=target_team_id, visibility=vis),
            current_user=current_user,
            container=container,
        )
        data = resp.model_dump(mode="json")
        adopted_msg = (
            f"Adopted post `{post_id}` into team `{target_team_id}` as document "
            f"**{data['document']['title']}** (`doc_id={data['document']['id']}`)."
        )
        return adopted_msg, data

    raise KeyError(f"Unknown MCP tool: {name}")


def _jsonrpc_error(req_id: Any, code: int, message: str, data: Any = None) -> dict[str, Any]:
    err: dict[str, Any] = {"code": code, "message": message}
    if data is not None:
        err["data"] = data
    return {"jsonrpc": "2.0", "id": req_id, "error": err}


async def handle_mcp_jsonrpc(
    payload: dict[str, Any],
    *,
    current_user: dict[str, Any] | None,
    container: ServiceContainer,
) -> tuple[int, dict[str, Any] | None]:
    """Process one MCP JSON-RPC 2.0 request and return `(http_status, response_body)`."""
    if not isinstance(payload, dict) or payload.get("jsonrpc") != "2.0":
        return 400, _jsonrpc_error(None, -32600, "Invalid JSON-RPC 2.0 request.")

    method = payload.get("method")
    req_id = payload.get("id")
    params = payload.get("params") or {}

    # Notifications carry no `id`
    if method == "notifications/initialized" or (
        isinstance(method, str) and method.startswith("notifications/") and req_id is None
    ):
        return 202, None

    if method == "initialize":
        client_version = str(params.get("protocolVersion") or MCP_PROTOCOL_VERSION)
        return 200, {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {
                "protocolVersion": client_version
                if client_version in {"2024-11-05", "2025-03-26"}
                else MCP_PROTOCOL_VERSION,
                "capabilities": {"tools": {"listChanged": False}},
                "serverInfo": MCP_SERVER_INFO,
                "instructions": (
                    "TeamVault MCP Server enforces OpenFGA zero-leakage document permissions. "
                    "Never guess or invent private document text. If a document appears in "
                    "locked_documents, offer to call teamvault_request_access for the user."
                ),
            },
        }

    if method == "ping":
        return 200, {"jsonrpc": "2.0", "id": req_id, "result": {}}

    if method == "tools/list":
        return 200, {
            "jsonrpc": "2.0",
            "id": req_id,
            "result": {"tools": TOOL_DEFINITIONS},
        }

    if method == "tools/call":
        if current_user is None:
            return 401, _jsonrpc_error(
                req_id,
                -32001,
                "Authentication required. Pass `Authorization: Bearer <TEAMVAULT_JWT>`.",
            )
        tool_name = params.get("name")
        arguments = params.get("arguments") or {}
        if not isinstance(tool_name, str) or not isinstance(arguments, dict):
            return 400, _jsonrpc_error(req_id, -32602, "Invalid tools/call parameters.")

        try:
            text_out, structured = await execute_mcp_tool(
                name=tool_name,
                arguments=arguments,
                current_user=current_user,
                container=container,
            )
            return 200, {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "content": [{"type": "text", "text": text_out}],
                    "structuredContent": structured,
                    "isError": False,
                },
            }
        except KeyError as exc:
            return 200, _jsonrpc_error(req_id, -32601, str(exc))
        except AppError as exc:
            return 200, {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "content": [{"type": "text", "text": f"[{exc.code.value}] {exc.message}"}],
                    "isError": True,
                },
            }
        except Exception as exc:
            logger.exception("MCP tool error for %s", tool_name)
            return 200, {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "content": [{"type": "text", "text": json.dumps({"error": str(exc)})}],
                    "isError": True,
                },
            }

    return 200, _jsonrpc_error(req_id, -32601, f"Method not found: {method}")
