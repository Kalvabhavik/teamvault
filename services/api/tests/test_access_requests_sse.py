"""Tests for Access Requests deduplication, 404 non-discoverable, TTL grants, and SSE notifications."""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from httpx import AsyncClient

from app.core.config import Settings
from app.dependencies import ServiceContainer
from app.main import create_app


@pytest.mark.asyncio
async def test_access_request_dedup_approve_ttl_and_notifications(
    client: AsyncClient, container: ServiceContainer
) -> None:
    alice = (
        await client.post(
            "/api/v1/auth/register",
            json={"email": "alice@college.edu", "password": "Password123!", "display_name": "Alice"},
        )
    ).json()
    bob = (
        await client.post(
            "/api/v1/auth/register",
            json={"email": "bob@college.edu", "password": "Password123!", "display_name": "Bob"},
        )
    ).json()
    alice_h = {"Authorization": f"Bearer {alice['access_token']}"}
    bob_h = {"Authorization": f"Bearer {bob['access_token']}"}

    team_id = (
        await client.post("/api/v1/teams", json={"name": "SRE Team"}, headers=alice_h)
    ).json()["id"]
    await client.post(
        f"/api/v1/teams/{team_id}/members",
        json={"email": "bob@college.edu", "role": "member"},
        headers=alice_h,
    )

    disc_doc = (
        await client.post(
            "/api/v1/documents/upload",
            data={
                "team_id": team_id,
                "title": "On-Call Matrix",
                "visibility": "private",
                "discoverable": "true",
            },
            files={"file": ("oncall.txt", b"PagerDuty escalation", "text/plain")},
            headers=alice_h,
        )
    ).json()

    hidden_doc = (
        await client.post(
            "/api/v1/documents/upload",
            data={
                "team_id": team_id,
                "title": "Hidden Vault",
                "visibility": "private",
                "discoverable": "false",
            },
            files={"file": ("vault.txt", b"Secret key", "text/plain")},
            headers=alice_h,
        )
    ).json()

    # Non-discoverable doc returns 404
    hidden_req = await client.post(
        "/api/v1/access-requests",
        json={"doc_id": hidden_doc["id"], "reason": "Probing"},
        headers=bob_h,
    )
    assert hidden_req.status_code == 404

    # First request -> 201 Created and notifies Alice via Redis Pub/Sub
    req1 = await client.post(
        "/api/v1/access-requests",
        json={"doc_id": disc_doc["id"], "reason": "Need escalation contact"},
        headers=bob_h,
    )
    assert req1.status_code == 201
    req_data = req1.json()
    assert req_data["status"] == "PENDING"

    # Duplicate request -> 200 OK returning existing PENDING row
    req2 = await client.post(
        "/api/v1/access-requests",
        json={"doc_id": disc_doc["id"], "reason": "Duplicate click"},
        headers=bob_h,
    )
    assert req2.status_code == 200
    assert req2.json()["id"] == req_data["id"]

    # Inbox & Sent views
    inbox = await client.get("/api/v1/access-requests/inbox?status=PENDING", headers=alice_h)
    assert inbox.status_code == 200
    assert len(inbox.json()["requests"]) == 1

    sent = await client.get("/api/v1/access-requests/sent", headers=bob_h)
    assert sent.status_code == 200
    assert len(sent.json()["requests"]) == 1

    # Non-owner cannot decide
    bob_decide = await client.post(
        f"/api/v1/access-requests/{req_data['id']}/decide",
        json={"decision": "approve", "expires_in_hours": 24},
        headers=bob_h,
    )
    assert bob_decide.status_code == 403

    # Owner approves with 24h TTL
    approve = await client.post(
        f"/api/v1/access-requests/{req_data['id']}/decide",
        json={"decision": "approve", "expires_in_hours": 24},
        headers=alice_h,
    )
    assert approve.status_code == 200
    approved = approve.json()
    assert approved["status"] == "APPROVED"
    assert approved["expires_at"] is not None

    # Re-deciding returns 409 CONFLICT
    re_decide = await client.post(
        f"/api/v1/access-requests/{req_data['id']}/decide",
        json={"decision": "deny"},
        headers=alice_h,
    )
    assert re_decide.status_code == 409

    # Verify OpenFGA temporal grant works now and fails closed after expiry
    doc_uuid = UUID(disc_doc["id"])
    bob_uuid = UUID(bob["user"]["id"])
    assert await container.openfga.check_document_viewer(
        user_id=bob_uuid, doc_id=doc_uuid, at_time=datetime.now(UTC)
    )
    assert not await container.openfga.check_document_viewer(
        user_id=bob_uuid,
        doc_id=doc_uuid,
        at_time=datetime.now(UTC) + timedelta(hours=25),
    )

    # Verify Redis notifications were published for both creation and decision
    event_types = [ev for _, ev, _ in container.redis.published]  # type: ignore[attr-defined]
    assert "access_request_created" in event_types
    assert "access_request_decided" in event_types


@pytest.mark.asyncio
async def test_notifications_sse_stream_query_token_and_events(
    client: AsyncClient, test_settings: Settings, container: ServiceContainer
) -> None:
    alice = (
        await client.post(
            "/api/v1/auth/register",
            json={"email": "alice@college.edu", "password": "Password123!", "display_name": "Alice"},
        )
    ).json()
    alice_uuid = UUID(alice["user"]["id"])

    app = create_app(settings=test_settings, container=container)
    disconnect_event = asyncio.Event()
    chunks: list[str] = []
    status_code_holder: list[int] = []
    published = False

    async def receive() -> dict:
        await disconnect_event.wait()
        return {"type": "http.disconnect"}

    async def send(message: dict) -> None:
        nonlocal published
        if message["type"] == "http.response.start":
            status_code_holder.append(message["status"])
        elif message["type"] == "http.response.body":
            text = message.get("body", b"").decode("utf-8")
            if text:
                chunks.append(text)
            joined_now = "".join(chunks)
            if not published and "event: connected" in joined_now:
                published = True
                await container.redis.publish_notification(
                    user_id=alice_uuid,
                    event_type="document_status_changed",
                    data={
                        "doc_id": "123",
                        "status": "READY",
                        "page_count": 5,
                        "error_message": None,
                    },
                )
            if "event: document_status_changed" in joined_now:
                disconnect_event.set()

    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "GET",
        "scheme": "http",
        "path": "/api/v1/notifications/stream",
        "raw_path": b"/api/v1/notifications/stream",
        "query_string": f"token={alice['access_token']}".encode(),
        "headers": [],
        "client": ("127.0.0.1", 12345),
        "server": ("testserver", 80),
    }
    await asyncio.wait_for(app(scope, receive, send), timeout=5.0)

    assert status_code_holder == [200]
    joined = "".join(chunks)
    assert "event: connected" in joined
    assert "event: document_status_changed" in joined
    assert '"status": "READY"' in joined
