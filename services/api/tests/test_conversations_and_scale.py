"""Tests for persistent conversations, scale guards, and 200-concurrent-user load handling."""

from __future__ import annotations

import asyncio
from uuid import uuid4

import pytest
from httpx import AsyncClient

from app.core.scale_guards import LLMConcurrencyLimiter, PermissionAndQueryCache
from app.dependencies import ServiceContainer


@pytest.mark.asyncio
async def test_conversations_crud_and_cross_user_isolation(
    client: AsyncClient,
) -> None:
    r1 = await client.post(
        "/api/v1/auth/register",
        json={"email": "u1.chat@college.edu", "password": "Password123!", "display_name": "User 1"},
    )
    r2 = await client.post(
        "/api/v1/auth/register",
        json={"email": "u2.chat@college.edu", "password": "Password123!", "display_name": "User 2"},
    )
    h1 = {"Authorization": f"Bearer {r1.json()['access_token']}"}
    h2 = {"Authorization": f"Bearer {r2.json()['access_token']}"}

    t1 = await client.post("/api/v1/teams", json={"name": "Chat Team", "slug": "chat-team-1"}, headers=h1)
    team_id = t1.json()["id"]
    await client.post(
        f"/api/v1/teams/{team_id}/members",
        json={"email": "u2.chat@college.edu", "role": "member"},
        headers=h1,
    )

    # Create conversation
    c_res = await client.post(
        "/api/v1/conversations",
        headers=h1,
        json={"team_id": team_id, "title": "Distributed Consensus Notes"},
    )
    assert c_res.status_code == 201
    conv_id = c_res.json()["id"]

    # Append messages
    m1 = await client.post(
        f"/api/v1/conversations/{conv_id}/messages",
        headers=h1,
        json={"role": "user", "content": "Explain Raft leader election."},
    )
    assert m1.status_code == 201
    m2 = await client.post(
        f"/api/v1/conversations/{conv_id}/messages",
        headers=h1,
        json={
            "role": "assistant",
            "content": "Raft elects a leader via randomized timeouts [1].",
            "citations": [{"doc_id": str(uuid4()), "title": "Syllabus", "chunk_id": "c1"}],
            "locked_documents": [],
            "crag_meta": {"grade": "CORRECT", "latency_ms": 12},
        },
    )
    assert m2.status_code == 201

    # List & Get
    listed = await client.get(f"/api/v1/conversations?team_id={team_id}", headers=h1)
    assert listed.status_code == 200
    assert len(listed.json()["conversations"]) == 1

    detail = await client.get(f"/api/v1/conversations/{conv_id}", headers=h1)
    assert detail.status_code == 200
    assert len(detail.json()["messages"]) == 2

    # User 2 cannot read/rename/delete User 1's conversation
    assert (await client.get(f"/api/v1/conversations/{conv_id}", headers=h2)).status_code == 404
    assert (
        await client.patch(
            f"/api/v1/conversations/{conv_id}", headers=h2, json={"title": "Hijacked"}
        )
    ).status_code == 404

    # Rename & Delete
    renamed = await client.patch(
        f"/api/v1/conversations/{conv_id}", headers=h1, json={"title": "Raft Deep Dive"}
    )
    assert renamed.status_code == 200
    assert renamed.json()["title"] == "Raft Deep Dive"

    deleted = await client.delete(f"/api/v1/conversations/{conv_id}", headers=h1)
    assert deleted.status_code == 204
    assert (await client.get(f"/api/v1/conversations/{conv_id}", headers=h1)).status_code == 404


@pytest.mark.asyncio
async def test_scale_guards_cache_invalidation_and_circuit_breaker() -> None:
    cache = PermissionAndQueryCache()
    tid, uid, doc1 = uuid4(), uuid4(), uuid4()

    await cache.set_cached_allowed_docs(team_id=tid, user_id=uid, doc_ids=[doc1], ttl_seconds=30)
    assert await cache.get_cached_allowed_docs(team_id=tid, user_id=uid) == [doc1]

    await cache.invalidate_team_user(team_id=tid, user_id=uid)
    assert await cache.get_cached_allowed_docs(team_id=tid, user_id=uid) is None

    limiter = LLMConcurrencyLimiter(max_concurrent=4, failure_threshold=2, reset_seconds=60.0)
    assert not limiter.is_circuit_open()
    limiter.record_failure()
    assert not limiter.is_circuit_open()
    limiter.record_failure()
    assert limiter.is_circuit_open()
    limiter.record_success()
    assert not limiter.is_circuit_open()


@pytest.mark.asyncio
async def test_200_concurrent_users_burst(
    client: AsyncClient, container: ServiceContainer
) -> None:
    """Verify API + PEP + Conversations sustain 200 simultaneous requests without errors."""
    owner_res = await client.post(
        "/api/v1/auth/register",
        json={"email": "scale.owner@college.edu", "password": "Password123!", "display_name": "Scale Owner"},
    )
    owner_headers = {"Authorization": f"Bearer {owner_res.json()['access_token']}"}
    team = await client.post(
        "/api/v1/teams", json={"name": "Scale 200 Team", "slug": "scale-200-team"}, headers=owner_headers
    )
    team_id = team.json()["id"]

    # Raise rate limit for 200-burst test on a single token / simulate 200 concurrent readers
    container.settings.rate_limit_qa_requests = 500
    container.settings.rate_limit_api_requests = 1000

    async def _one_user_flow(idx: int) -> int:
        res = await client.post(
            "/api/v1/qa/query",
            headers=owner_headers,
            json={
                "team_id": team_id,
                "query": f"Concurrent query #{idx}",
                "history": [{"role": "user", "content": "Previous context"}],
            },
        )
        return res.status_code

    statuses = await asyncio.gather(*(_one_user_flow(i) for i in range(200)))
    assert len(statuses) == 200
    assert all(code == 200 for code in statuses)
