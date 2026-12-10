"""Tests for Q&A SSE pipeline: OpenFGA PEP zero-leakage, GraphRAG, CRAG, Discovery Probe, Rate Limit."""

from __future__ import annotations

import json
from uuid import UUID

import pytest
from httpx import AsyncClient

from app.dependencies import ServiceContainer
from app.services.embeddings import deterministic_dense_embedding


def _parse_sse_events(body: str) -> list[tuple[str, dict]]:
    events: list[tuple[str, dict]] = []
    for block in body.strip().split("\n\n"):
        if not block.strip():
            continue
        ev_name = ""
        ev_data = {}
        for line in block.splitlines():
            if line.startswith("event:"):
                ev_name = line.split(":", 1)[1].strip()
            elif line.startswith("data:"):
                ev_data = json.loads(line.split(":", 1)[1].strip())
        if ev_name:
            events.append((ev_name, ev_data))
    return events


@pytest.mark.asyncio
async def test_qa_zero_leakage_locked_discovery_and_approval_rerun(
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
        await client.post("/api/v1/teams", json={"name": "Platform SRE"}, headers=alice_h)
    ).json()["id"]
    await client.post(
        f"/api/v1/teams/{team_id}/members",
        json={"email": "bob@college.edu", "role": "member"},
        headers=alice_h,
    )

    # Upload 3 documents: public, private+discoverable, private+non-discoverable
    pub_doc = (
        await client.post(
            "/api/v1/documents/upload",
            data={"team_id": team_id, "title": "SRE Runbook", "visibility": "public"},
            files={"file": ("runbook.md", b"Database failover RTO is 15 minutes.", "text/markdown")},
            headers=alice_h,
        )
    ).json()
    disc_doc = (
        await client.post(
            "/api/v1/documents/upload",
            data={
                "team_id": team_id,
                "title": "On-Call Escalation Matrix",
                "visibility": "private",
                "discoverable": "true",
            },
            files={"file": ("oncall.txt", b"Escalation phone: +1-555-SECRET-999", "text/plain")},
            headers=alice_h,
        )
    ).json()
    hidden_doc = (
        await client.post(
            "/api/v1/documents/upload",
            data={
                "team_id": team_id,
                "title": "Hidden Incident Audit",
                "visibility": "private",
                "discoverable": "false",
            },
            files={"file": ("hidden.txt", b"Secret root cause: TOPSECRET_TOKEN_42", "text/plain")},
            headers=alice_h,
        )
    ).json()

    # Mark all 3 READY and index into Qdrant + Neo4j
    team_uuid = UUID(team_id)
    for d, text, vis, disc in [
        (pub_doc, "Database failover RTO is 15 minutes during primary outage.", "public", False),
        (disc_doc, "On-Call Escalation contact is Alice at +1-555-SECRET-999 for failover.", "private", True),
        (hidden_doc, "TOPSECRET_TOKEN_42 failover bypass secret audit.", "private", False),
    ]:
        did = UUID(d["id"])
        container.postgres.documents[did]["status"] = "READY"  # type: ignore[attr-defined]
        container.postgres.documents[did]["chunk_count"] = 1  # type: ignore[attr-defined]
        container.qdrant.add_chunk(  # type: ignore[attr-defined]
            chunk_id=f"chunk-{did}",
            doc_id=did,
            team_id=team_uuid,
            title=d["title"],
            page_number=2,
            section_title="Failover",
            visibility=vis,
            discoverable=disc,
            text=text,
            dense_vector=deterministic_dense_embedding(text),
        )

    # Also add Neo4j GraphRAG facts for public and private docs
    container.neo4j.add_edge(  # type: ignore[attr-defined]
        doc_id=UUID(pub_doc["id"]),
        team_id=team_uuid,
        visibility="public",
        source_name="PrimaryDB",
        relation_type="FAILOVER_RTO",
        target_name="15 Minutes",
        evidence="SRE Runbook section Failover",
    )
    container.neo4j.add_edge(  # type: ignore[attr-defined]
        doc_id=UUID(disc_doc["id"]),
        team_id=team_uuid,
        visibility="private",
        source_name="Failover",
        relation_type="ESCALATE_TO",
        target_name="+1-555-SECRET-999",
    )

    # Bob queries BEFORE approval
    qa1 = await client.post(
        "/api/v1/qa/query",
        json={"team_id": team_id, "query": "What is the database failover RTO and escalation contact?", "top_k": 6},
        headers=bob_h,
    )
    assert qa1.status_code == 200
    events1 = _parse_sse_events(qa1.text)
    event_names1 = [name for name, _ in events1]
    assert "status" in event_names1
    assert "token" in event_names1
    assert "citations" in event_names1
    assert "locked_documents" in event_names1
    assert "crag_meta" in event_names1
    assert event_names1[-1] == "done"

    full_stream_text_1 = "".join(p["text"] for n, p in events1 if n == "token")
    # Zero-leakage assertions!
    assert "15 minutes" in full_stream_text_1.lower()
    assert "+1-555-SECRET-999" not in qa1.text
    assert "TOPSECRET_TOKEN_42" not in qa1.text
    assert "Hidden Incident Audit" not in qa1.text

    locked_ev1 = next(p for n, p in events1 if n == "locked_documents")
    assert len(locked_ev1["locked_documents"]) == 1
    assert locked_ev1["locked_documents"][0]["doc_id"] == disc_doc["id"]
    assert locked_ev1["locked_documents"][0]["title"] == "On-Call Escalation Matrix"
    assert locked_ev1["locked_documents"][0]["request_status"] == "NONE"

    # Bob requests access & Alice approves
    req_resp = await client.post(
        "/api/v1/access-requests",
        json={"doc_id": disc_doc["id"], "reason": "On-call drill"},
        headers=bob_h,
    )
    assert req_resp.status_code == 201
    req_id = req_resp.json()["id"]
    await client.post(
        f"/api/v1/access-requests/{req_id}/decide",
        json={"decision": "approve", "expires_in_hours": 24},
        headers=alice_h,
    )

    # Bob re-runs query AFTER approval -> private content & citations now appear, hidden still hidden!
    qa2 = await client.post(
        "/api/v1/qa/query",
        json={"team_id": team_id, "query": "What is the database failover RTO and escalation contact?", "top_k": 6},
        headers=bob_h,
    )
    assert qa2.status_code == 200
    events2 = _parse_sse_events(qa2.text)
    full_stream_text_2 = "".join(p["text"] for n, p in events2 if n == "token")
    assert "+1-555-SECRET-999" in full_stream_text_2
    assert "TOPSECRET_TOKEN_42" not in qa2.text
    locked_ev2 = next(p for n, p in events2 if n == "locked_documents")
    assert locked_ev2["locked_documents"] == []

    # Security invariant #1: If Bob is removed from the team, even approved docs are blocked (403)
    container.postgres.memberships.pop((team_uuid, UUID(bob["user"]["id"])), None)  # type: ignore[attr-defined]
    qa3 = await client.post(
        "/api/v1/qa/query",
        json={"team_id": team_id, "query": "escalation contact", "top_k": 6},
        headers=bob_h,
    )
    assert qa3.status_code == 403


@pytest.mark.asyncio
async def test_qa_rate_limiter_enforces_429(
    client: AsyncClient, container: ServiceContainer
) -> None:
    alice = (
        await client.post(
            "/api/v1/auth/register",
            json={"email": "alice@college.edu", "password": "Password123!", "display_name": "Alice"},
        )
    ).json()
    alice_h = {"Authorization": f"Bearer {alice['access_token']}"}
    team_id = (
        await client.post("/api/v1/teams", json={"name": "Rate Team"}, headers=alice_h)
    ).json()["id"]

    container.settings.rate_limit_qa_requests = 2
    r1 = await client.post("/api/v1/qa/query", json={"team_id": team_id, "query": "hi"}, headers=alice_h)
    r2 = await client.post("/api/v1/qa/query", json={"team_id": team_id, "query": "hi"}, headers=alice_h)
    r3 = await client.post("/api/v1/qa/query", json={"team_id": team_id, "query": "hi"}, headers=alice_h)
    assert r1.status_code == 200
    assert r2.status_code == 200
    assert r3.status_code == 429
    assert r3.json()["error"]["code"] == "RATE_LIMITED"
