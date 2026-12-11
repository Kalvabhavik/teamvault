"""Tests for Groq LiteLLM provider routing and PEP-enforced TeamVault MCP server."""

from __future__ import annotations

import importlib.util
import io
import json
import sys
from pathlib import Path
from uuid import UUID

import pytest
from httpx import AsyncClient

from app.core.config import Settings
from app.core.llm_provider import has_llm_key, resolve_llm_model_and_key
from app.dependencies import ServiceContainer
from app.services.embeddings import deterministic_dense_embedding


def test_groq_llm_provider_resolution() -> None:
    prod_groq = Settings(
        environment="production",
        groq_api_key="gsk_test_groq_key",
        openai_api_key="",
        litellm_model="gpt-4o-mini",
        litellm_fast_model="gpt-4o-mini",
    )
    assert has_llm_key(prod_groq) is True
    main_model, main_key = resolve_llm_model_and_key(prod_groq, fast=False)
    fast_model, fast_key = resolve_llm_model_and_key(prod_groq, fast=True)
    assert main_model == "groq/llama-3.3-70b-versatile"
    assert fast_model == "groq/llama-3.1-8b-instant"
    assert main_key == "gsk_test_groq_key"
    assert fast_key == "gsk_test_groq_key"

    test_env = Settings(environment="test", groq_api_key="gsk_ignored_in_tests")
    assert has_llm_key(test_env) is False


@pytest.mark.asyncio
async def test_mcp_http_protocol_and_zero_leakage_approval_flow(
    client: AsyncClient, container: ServiceContainer
) -> None:
    # 1. Discovery + initialize + tools/list
    disc = await client.get("/mcp")
    assert disc.status_code == 200
    assert disc.json()["server"]["name"] == "teamvault-mcp"
    assert "teamvault_ask" in disc.json()["tools"]

    init_resp = await client.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-03-26"}},
    )
    assert init_resp.status_code == 200
    assert init_resp.json()["result"]["serverInfo"]["name"] == "teamvault-mcp"

    list_resp = await client.post(
        "/mcp",
        json={"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}},
    )
    assert list_resp.status_code == 200
    tool_names = {t["name"] for t in list_resp.json()["result"]["tools"]}
    assert {"teamvault_ask", "teamvault_list_teams", "teamvault_list_documents", "teamvault_request_access"} <= tool_names

    # Unauthenticated tools/call must fail closed with HTTP 401
    unauth = await client.post(
        "/mcp",
        json={
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {"name": "teamvault_list_teams", "arguments": {}},
        },
    )
    assert unauth.status_code == 401

    # 2. Register Alice (owner) & Bob (requester), create team, upload public + private discoverable docs
    alice = (
        await client.post(
            "/api/v1/auth/register",
            json={"email": "alice@mcp.edu", "password": "Password123!", "display_name": "Alice"},
        )
    ).json()
    bob = (
        await client.post(
            "/api/v1/auth/register",
            json={"email": "bob@mcp.edu", "password": "Password123!", "display_name": "Bob"},
        )
    ).json()
    alice_h = {"Authorization": f"Bearer {alice['access_token']}"}
    bob_h = {"Authorization": f"Bearer {bob['access_token']}"}

    team_id = (
        await client.post("/api/v1/teams", json={"name": "MCP Security Lab"}, headers=alice_h)
    ).json()["id"]
    await client.post(
        f"/api/v1/teams/{team_id}/members",
        json={"email": "bob@mcp.edu", "role": "member"},
        headers=alice_h,
    )

    pub_doc = (
        await client.post(
            "/api/v1/documents/upload",
            data={"team_id": team_id, "title": "Public MCP Architecture", "visibility": "public"},
            files={"file": ("pub.md", b"TeamVault connects via /mcp Streamable HTTP.", "text/markdown")},
            headers=alice_h,
        )
    ).json()
    priv_doc = (
        await client.post(
            "/api/v1/documents/upload",
            data={
                "team_id": team_id,
                "title": "Confidential Vault Codes",
                "visibility": "private",
                "discoverable": "true",
            },
            files={"file": ("vault.txt", b"Secret vault code CANARY-MCP-9941 for access.", "text/plain")},
            headers=alice_h,
        )
    ).json()

    team_uuid = UUID(team_id)
    for d, text, vis, disc_flag in [
        (pub_doc, "TeamVault connects via /mcp Streamable HTTP endpoint.", "public", False),
        (priv_doc, "Confidential vault code is CANARY-MCP-9941 for access.", "private", True),
    ]:
        did = UUID(d["id"])
        container.postgres.documents[did]["status"] = "READY"  # type: ignore[attr-defined]
        container.postgres.documents[did]["chunk_count"] = 1  # type: ignore[attr-defined]
        container.qdrant.add_chunk(  # type: ignore[attr-defined]
            chunk_id=f"chunk-{did}",
            doc_id=did,
            team_id=team_uuid,
            title=d["title"],
            section_title="General",
            page_number=1,
            text=text,
            visibility=vis,
            discoverable=disc_flag,
            dense_vector=deterministic_dense_embedding(text),
        )
        await container.openfga.write_document_initial_tuples(  # type: ignore[attr-defined]
            doc_id=did,
            team_id=team_uuid,
            owner_id=UUID(alice["user"]["id"]),
            visibility=vis,
        )

    # 3. Bob calls teamvault_ask BEFORE approval -> ZERO LEAKAGE of CANARY-MCP-9941
    ask_before = await client.post(
        "/mcp",
        headers=bob_h,
        json={
            "jsonrpc": "2.0",
            "id": 4,
            "method": "tools/call",
            "params": {
                "name": "teamvault_ask",
                "arguments": {"team_id": team_id, "query": "What is the confidential vault code for access?"},
            },
        },
    )
    assert ask_before.status_code == 200
    raw_before = ask_before.text
    assert "CANARY-MCP-9941" not in ask_before.json()["result"]["structuredContent"]["answer"]
    for chunk_c in ask_before.json()["result"]["structuredContent"]["citations"]:
        assert "CANARY-MCP-9941" not in chunk_c["snippet"]
    locked_docs = ask_before.json()["result"]["structuredContent"]["locked_documents"]
    assert len(locked_docs) == 1
    assert locked_docs[0]["doc_id"] == priv_doc["id"]
    assert "CANARY-MCP-9941" not in json.dumps(locked_docs)
    assert "Locked Private Documents" in raw_before

    # 4. Bob requests access via MCP tool -> Alice approves -> Bob re-runs teamvault_ask
    req_resp = await client.post(
        "/mcp",
        headers=bob_h,
        json={
            "jsonrpc": "2.0",
            "id": 5,
            "method": "tools/call",
            "params": {
                "name": "teamvault_request_access",
                "arguments": {"doc_id": priv_doc["id"], "reason": "Need via Claude Desktop"},
            },
        },
    )
    assert req_resp.status_code == 200
    request_id = req_resp.json()["result"]["structuredContent"]["id"]

    dec_resp = await client.post(
        f"/api/v1/access-requests/{request_id}/decide",
        json={"decision": "approve"},
        headers=alice_h,
    )
    assert dec_resp.status_code == 200

    ask_after = await client.post(
        "/mcp",
        headers=bob_h,
        json={
            "jsonrpc": "2.0",
            "id": 6,
            "method": "tools/call",
            "params": {
                "name": "teamvault_ask",
                "arguments": {"team_id": team_id, "query": "What is the confidential vault code?"},
            },
        },
    )
    assert ask_after.status_code == 200
    sc_after = ask_after.json()["result"]["structuredContent"]
    assert "CANARY-MCP-9941" in sc_after["answer"]
    assert len(sc_after["locked_documents"]) == 0


def test_stdio_mcp_bridge_loop() -> None:
    mcp_path = Path(__file__).resolve().parents[2] / "mcp" / "teamvault_mcp.py"
    spec = importlib.util.spec_from_file_location("teamvault_mcp", mcp_path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    client = mod.TeamVaultMcpClient(api_url="http://localhost:8000", token="jwt-demo")
    seen: list[tuple[str, dict, str | None]] = []

    def fake_post(path: str, body: dict, bearer: str | None = None):
        seen.append((path, body, bearer))
        return 200, {"jsonrpc": "2.0", "id": body.get("id"), "result": {"ok": True}}

    client._http_post_json = fake_post  # type: ignore[method-assign]

    stdin_buf = io.StringIO(
        "\n".join(
            [
                json.dumps({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}}),
                json.dumps({"jsonrpc": "2.0", "method": "notifications/initialized"}),
                json.dumps({"jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": {"name": "teamvault_list_teams", "arguments": {}}}),
            ]
        )
        + "\n"
    )
    stdout_buf = io.StringIO()
    old_in, old_out = sys.stdin, sys.stdout
    try:
        sys.stdin, sys.stdout = stdin_buf, stdout_buf
        mod.run_stdio_loop(client)
    finally:
        sys.stdin, sys.stdout = old_in, old_out

    lines = [json.loads(line) for line in stdout_buf.getvalue().strip().splitlines()]
    assert len(lines) == 2
    assert lines[0]["id"] == 1
    assert lines[1]["id"] == 2
    assert seen[1][2] == "jwt-demo"
