"""API tests for Innovation Feed publish security, cross-team adoption, likes, and comments."""

from __future__ import annotations

from uuid import UUID

import pytest
from httpx import AsyncClient

from app.dependencies import ServiceContainer


@pytest.mark.asyncio
async def test_feed_publish_security_adopt_like_and_comments(
    client: AsyncClient, container: ServiceContainer
) -> None:
    r1 = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "alice.feed@college.edu",
            "password": "Password123!",
            "display_name": "Alice Lab",
        },
    )
    r2 = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "bob.feed@college.edu",
            "password": "Password123!",
            "display_name": "Bob Team",
        },
    )
    alice_auth = r1.json()
    bob_auth = r2.json()
    alice_headers = {"Authorization": f"Bearer {alice_auth['access_token']}"}
    bob_headers = {"Authorization": f"Bearer {bob_auth['access_token']}"}

    t1 = await client.post(
        "/api/v1/teams",
        json={"name": "AI-402 Systems Lab", "slug": "ai-402-feed"},
        headers=alice_headers,
    )
    t2 = await client.post(
        "/api/v1/teams",
        json={"name": "CS-301 Team", "slug": "cs-301-feed"},
        headers=bob_headers,
    )
    lab_team = t1.json()
    bob_team = t2.json()

    # Upload 1 public and 1 private document in Alice's lab team
    pub_res = await client.post(
        "/api/v1/documents/upload",
        headers=alice_headers,
        data={
            "team_id": lab_team["id"],
            "visibility": "public",
            "title": "Quantization Paper",
            "discoverable": "false",
        },
        files={"file": ("quant.md", b"# Quantization\n4-bit Qdrant speedup.", "text/markdown")},
    )
    assert pub_res.status_code == 202
    pub_doc_id = pub_res.json()["id"]

    priv_res = await client.post(
        "/api/v1/documents/upload",
        headers=alice_headers,
        data={
            "team_id": lab_team["id"],
            "visibility": "private",
            "title": "Secret Lab Key",
            "discoverable": "true",
        },
        files={"file": ("secret.md", b"# Secret\nPrivate lab credentials.", "text/markdown")},
    )
    assert priv_res.status_code == 202
    priv_doc_id = priv_res.json()["id"]

    # Simulate worker indexing completion in fake store
    for did in (UUID(pub_doc_id), UUID(priv_doc_id)):
        container.postgres.documents[did]["status"] = "READY"  # type: ignore[attr-defined]
        container.postgres.documents[did]["chunk_count"] = 2  # type: ignore[attr-defined]
        await container.openfga.write_document_initial_tuples(
            doc_id=did,
            team_id=UUID(lab_team["id"]),
            owner_id=UUID(alice_auth["user"]["id"]),
            visibility=container.postgres.documents[did]["visibility"],  # type: ignore[attr-defined]
        )

    # 1. Security: attaching a PRIVATE doc to cross_team post must fail 403
    blocked_post = await client.post(
        "/api/v1/feed/posts",
        headers=alice_headers,
        json={
            "team_id": lab_team["id"],
            "title": "Attempt Private Cross-Team",
            "summary": "Should be blocked",
            "tags": ["Security"],
            "scope": "cross_team",
            "source_doc_id": priv_doc_id,
        },
    )
    assert blocked_post.status_code == 403

    # 2. Publishing public doc cross_team succeeds 201
    created_post = await client.post(
        "/api/v1/feed/posts",
        headers=alice_headers,
        json={
            "team_id": lab_team["id"],
            "title": "4-bit Qdrant Quantization Benchmarks",
            "summary": "Saved 60% RAM with <1% recall drop.",
            "tags": ["Qdrant", "RAG"],
            "scope": "cross_team",
            "source_doc_id": pub_doc_id,
        },
    )
    assert created_post.status_code == 201
    post_id = created_post.json()["id"]

    # 3. Bob (in another team) sees the cross_team post & adopts it to CS-301 Vector DB
    feed_list = await client.get(
        f"/api/v1/feed/posts?team_id={bob_team['id']}&scope=cross_team",
        headers=bob_headers,
    )
    assert feed_list.status_code == 200
    assert any(p["id"] == post_id for p in feed_list.json()["posts"])

    adopt_res = await client.post(
        f"/api/v1/feed/posts/{post_id}/adopt",
        headers=bob_headers,
        json={"target_team_id": bob_team["id"], "visibility": "public"},
    )
    assert adopt_res.status_code == 202
    adopt_body = adopt_res.json()
    assert adopt_body["adoption_count"] == 1
    assert adopt_body["deduplicated"] is False
    assert adopt_body["document"]["team_id"] == bob_team["id"]
    assert any(
        ev["event_type"] == "document.adopted"
        and ev["payload_json"]["forked_from_doc_id"] == pub_doc_id
        for ev in container.postgres.outbox_events  # type: ignore[attr-defined]
    )

    # Deduplication on second adopt
    adopt_again = await client.post(
        f"/api/v1/feed/posts/{post_id}/adopt",
        headers=bob_headers,
        json={"target_team_id": bob_team["id"], "visibility": "public"},
    )
    assert adopt_again.status_code == 202
    assert adopt_again.json()["deduplicated"] is True

    # 4. Like toggle & comments
    like1 = await client.post(f"/api/v1/feed/posts/{post_id}/like", headers=bob_headers)
    assert like1.status_code == 200
    assert like1.json() == {"post_id": post_id, "liked": True, "like_count": 1}

    like2 = await client.post(f"/api/v1/feed/posts/{post_id}/like", headers=bob_headers)
    assert like2.status_code == 200
    assert like2.json() == {"post_id": post_id, "liked": False, "like_count": 0}

    comment_res = await client.post(
        f"/api/v1/feed/posts/{post_id}/comments",
        headers=bob_headers,
        json={"body": "Adopted into CS-301! Works great."},
    )
    assert comment_res.status_code == 201
    assert comment_res.json()["body"] == "Adopted into CS-301! Works great."

    comments_list = await client.get(
        f"/api/v1/feed/posts/{post_id}/comments", headers=bob_headers
    )
    assert comments_list.status_code == 200
    assert len(comments_list.json()["comments"]) == 1
