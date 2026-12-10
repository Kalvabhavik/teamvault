"""Tests for Auth (register/login/me) and Teams endpoints + error envelopes."""

from __future__ import annotations

import pytest
from httpx import AsyncClient

from app.dependencies import ServiceContainer


async def _register(
    client: AsyncClient, email: str, display_name: str, password: str = "StrongPass123!"
) -> dict:
    resp = await client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": password, "display_name": display_name},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


@pytest.mark.asyncio
async def test_auth_register_login_me_and_conflicts(client: AsyncClient) -> None:
    alice = await _register(client, "alice@college.edu", "Alice")
    assert alice["token_type"] == "bearer"
    assert alice["user"]["email"] == "alice@college.edu"

    # Duplicate email returns 409 CONFLICT in standard error envelope
    dup = await client.post(
        "/api/v1/auth/register",
        json={"email": "alice@college.edu", "password": "StrongPass123!", "display_name": "Alice2"},
    )
    assert dup.status_code == 409
    assert dup.json()["error"]["code"] == "CONFLICT"

    # Login succeeds
    login_ok = await client.post(
        "/api/v1/auth/login",
        json={"email": "alice@college.edu", "password": "StrongPass123!"},
    )
    assert login_ok.status_code == 200
    token = login_ok.json()["access_token"]

    # Wrong password returns 401
    login_bad = await client.post(
        "/api/v1/auth/login",
        json={"email": "alice@college.edu", "password": "wrong-password"},
    )
    assert login_bad.status_code == 401
    assert login_bad.json()["error"]["code"] == "UNAUTHORIZED"

    # /me succeeds with Bearer token and fails without
    me_resp = await client.get(
        "/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"}
    )
    assert me_resp.status_code == 200
    assert me_resp.json()["display_name"] == "Alice"
    assert "X-Correlation-ID" in me_resp.headers

    no_auth = await client.get("/api/v1/auth/me")
    assert no_auth.status_code == 401
    assert no_auth.json()["error"]["code"] == "UNAUTHORIZED"


@pytest.mark.asyncio
async def test_teams_crud_and_openfga_sync(
    client: AsyncClient, container: ServiceContainer
) -> None:
    alice = await _register(client, "alice@college.edu", "Alice")
    bob = await _register(client, "bob@college.edu", "Bob")
    await _register(client, "carol@college.edu", "Carol")

    alice_headers = {"Authorization": f"Bearer {alice['access_token']}"}
    bob_headers = {"Authorization": f"Bearer {bob['access_token']}"}

    # Create team with auto-slug
    team_resp = await client.post(
        "/api/v1/teams",
        json={"name": "CS-301 Distributed Systems"},
        headers=alice_headers,
    )
    assert team_resp.status_code == 201
    team = team_resp.json()
    assert team["role"] == "admin"
    assert team["slug"] == "cs-301-distributed-systems"

    # Duplicate slug returns 409
    dup_team = await client.post(
        "/api/v1/teams",
        json={"name": "Another", "slug": "cs-301-distributed-systems"},
        headers=alice_headers,
    )
    assert dup_team.status_code == 409

    # Add Bob as member
    add_bob = await client.post(
        f"/api/v1/teams/{team['id']}/members",
        json={"email": "bob@college.edu", "role": "member"},
        headers=alice_headers,
    )
    assert add_bob.status_code == 201
    assert add_bob.json()["role"] == "member"

    # Non-admin Bob cannot add Carol
    bob_tries = await client.post(
        f"/api/v1/teams/{team['id']}/members",
        json={"email": "carol@college.edu", "role": "member"},
        headers=bob_headers,
    )
    assert bob_tries.status_code == 403
    assert bob_tries.json()["error"]["code"] == "FORBIDDEN"

    # Bob sees team in GET /teams
    bob_teams = await client.get("/api/v1/teams", headers=bob_headers)
    assert bob_teams.status_code == 200
    assert len(bob_teams.json()["teams"]) == 1
    assert bob_teams.json()["teams"][0]["role"] == "member"

    # Unknown user returns 404
    missing_user = await client.post(
        f"/api/v1/teams/{team['id']}/members",
        json={"email": "nobody@college.edu", "role": "member"},
        headers=alice_headers,
    )
    assert missing_user.status_code == 404

    # Verify OpenFGA synced admin & member
    from uuid import UUID

    tid = UUID(team["id"])
    assert UUID(alice["user"]["id"]) in container.openfga.team_admins[tid]  # type: ignore[attr-defined]
    assert UUID(bob["user"]["id"]) in container.openfga.team_members[tid]  # type: ignore[attr-defined]
