"""Tests for Document upload (MinIO + Outbox), dedup scoping, visibility, and 404 rules."""

from __future__ import annotations

from uuid import UUID

import pytest
from httpx import AsyncClient

from app.dependencies import ServiceContainer


async def _setup_team_with_two_users(client: AsyncClient) -> tuple[dict, dict, str]:
    r1 = await client.post(
        "/api/v1/auth/register",
        json={"email": "alice@college.edu", "password": "Password123!", "display_name": "Alice"},
    )
    r2 = await client.post(
        "/api/v1/auth/register",
        json={"email": "bob@college.edu", "password": "Password123!", "display_name": "Bob"},
    )
    alice = r1.json()
    bob = r2.json()
    alice_headers = {"Authorization": f"Bearer {alice['access_token']}"}
    t = await client.post("/api/v1/teams", json={"name": "Eng Team"}, headers=alice_headers)
    team_id = t.json()["id"]
    await client.post(
        f"/api/v1/teams/{team_id}/members",
        json={"email": "bob@college.edu", "role": "member"},
        headers=alice_headers,
    )
    return alice, bob, team_id


@pytest.mark.asyncio
async def test_upload_dedup_scoping_and_outbox(
    client: AsyncClient, container: ServiceContainer
) -> None:
    alice, bob, team_id = await _setup_team_with_two_users(client)
    alice_headers = {"Authorization": f"Bearer {alice['access_token']}"}
    bob_headers = {"Authorization": f"Bearer {bob['access_token']}"}

    payload = b"Confidential exam key: Question 1 answer is B."

    # Alice uploads private non-discoverable doc
    up1 = await client.post(
        "/api/v1/documents/upload",
        data={
            "team_id": team_id,
            "title": "Exam Key",
            "visibility": "private",
            "discoverable": "false",
        },
        files={"file": ("exam_key.txt", payload, "text/plain")},
        headers=alice_headers,
    )
    assert up1.status_code == 202
    doc1 = up1.json()
    assert doc1["deduplicated"] is False
    assert doc1["status"] == "PENDING"
    assert len(container.minio.objects) == 1  # type: ignore[attr-defined]
    assert len(container.postgres.outbox_events) == 1  # type: ignore[attr-defined]

    # Alice re-uploading identical bytes deduplicates cleanly
    up1_dup = await client.post(
        "/api/v1/documents/upload",
        data={"team_id": team_id, "visibility": "private", "discoverable": "false"},
        files={"file": ("exam_key.txt", payload, "text/plain")},
        headers=alice_headers,
    )
    assert up1_dup.status_code == 202
    assert up1_dup.json()["deduplicated"] is True
    assert up1_dup.json()["id"] == doc1["id"]

    # Security invariant #2: Bob uploading identical bytes must NOT deduplicate against Alice's private doc
    up_bob = await client.post(
        "/api/v1/documents/upload",
        data={"team_id": team_id, "title": "Bob Notes", "visibility": "private", "discoverable": "false"},
        files={"file": ("bob_notes.txt", payload, "text/plain")},
        headers=bob_headers,
    )
    assert up_bob.status_code == 202
    assert up_bob.json()["deduplicated"] is False
    assert up_bob.json()["id"] != doc1["id"]


@pytest.mark.asyncio
async def test_document_listing_and_non_discoverable_404_hiding(
    client: AsyncClient, container: ServiceContainer
) -> None:
    alice, bob, team_id = await _setup_team_with_two_users(client)
    alice_headers = {"Authorization": f"Bearer {alice['access_token']}"}
    bob_headers = {"Authorization": f"Bearer {bob['access_token']}"}

    # 1. Public doc
    pub_resp = await client.post(
        "/api/v1/documents/upload",
        data={"team_id": team_id, "title": "Public Syllabus", "visibility": "public"},
        files={"file": ("syllabus.md", b"# Syllabus\nWeek 1", "text/markdown")},
        headers=alice_headers,
    )
    pub_id = pub_resp.json()["id"]

    # 2. Private discoverable doc
    disc_resp = await client.post(
        "/api/v1/documents/upload",
        data={
            "team_id": team_id,
            "title": "On-Call Matrix",
            "visibility": "private",
            "discoverable": "true",
        },
        files={"file": ("oncall.txt", b"Primary: Alice", "text/plain")},
        headers=alice_headers,
    )
    disc_id = disc_resp.json()["id"]

    # 3. Private non-discoverable doc
    hidden_resp = await client.post(
        "/api/v1/documents/upload",
        data={
            "team_id": team_id,
            "title": "Secret Salaries",
            "visibility": "private",
            "discoverable": "false",
        },
        files={"file": ("salaries.txt", b"Top secret", "text/plain")},
        headers=alice_headers,
    )
    hidden_id = hidden_resp.json()["id"]

    # Bob lists documents: sees Public + Discoverable Private, NEVER Secret Salaries
    bob_list = await client.get(f"/api/v1/documents?team_id={team_id}", headers=bob_headers)
    assert bob_list.status_code == 200
    bob_titles = {d["title"] for d in bob_list.json()["documents"]}
    assert bob_titles == {"Public Syllabus", "On-Call Matrix"}

    # Security invariant #3: Bob calling /status or /visibility on hidden doc gets 404 (not 403!)
    hidden_status = await client.get(f"/api/v1/documents/{hidden_id}/status", headers=bob_headers)
    assert hidden_status.status_code == 404

    hidden_patch = await client.patch(
        f"/api/v1/documents/{hidden_id}/visibility",
        json={"visibility": "public", "discoverable": False},
        headers=bob_headers,
    )
    assert hidden_patch.status_code == 404

    # Bob calling /visibility on discoverable doc gets 403 (owner only)
    disc_patch = await client.patch(
        f"/api/v1/documents/{disc_id}/visibility",
        json={"visibility": "public", "discoverable": False},
        headers=bob_headers,
    )
    assert disc_patch.status_code == 403

    # Alice toggles public doc to private non-discoverable -> updates Postgres + OpenFGA + Qdrant + Neo4j
    container.neo4j.add_edge(  # type: ignore[attr-defined]
        doc_id=UUID(pub_id),
        team_id=UUID(team_id),
        visibility="public",
        source_name="Syllabus",
        relation_type="COVERS",
        target_name="Distributed Systems",
    )
    toggle = await client.patch(
        f"/api/v1/documents/{pub_id}/visibility",
        json={"visibility": "private", "discoverable": False},
        headers=alice_headers,
    )
    assert toggle.status_code == 200
    assert toggle.json()["visibility"] == "private"
    assert UUID(pub_id) not in container.openfga.doc_public  # type: ignore[attr-defined]
    assert container.neo4j.edges[0]["visibility"] == "private"  # type: ignore[attr-defined]
