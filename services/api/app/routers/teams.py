"""Team management endpoints syncing PostgreSQL and OpenFGA."""

from __future__ import annotations

import re
import uuid
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends

from app.core.errors import AppError, ErrorCode
from app.dependencies import ServiceContainer, get_container, get_current_user
from app.schemas.teams import (
    AddTeamMemberRequest,
    CreateTeamRequest,
    TeamListResponse,
    TeamMemberOut,
    TeamOut,
)

router = APIRouter(prefix="/api/v1/teams", tags=["teams"])

_SLUG_PATTERN = re.compile(r"^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$")


def _slugify(name: str) -> str:
    raw = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    raw = re.sub(r"-{2,}", "-", raw)
    if len(raw) < 3:
        raw = f"{raw or 'team'}-{uuid.uuid4().hex[:4]}"
    if len(raw) > 64:
        raw = raw[:64].rstrip("-")
    if not _SLUG_PATTERN.match(raw):
        raw = f"team-{uuid.uuid4().hex[:6]}"
    return raw


@router.get("", response_model=TeamListResponse, status_code=200)
async def list_teams(
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> TeamListResponse:
    """List teams the authenticated user belongs to."""
    rows = await container.postgres.list_user_teams(current_user["id"])
    return TeamListResponse(
        teams=[
            TeamOut(
                id=row["id"],
                name=row["name"],
                slug=row["slug"],
                role=row["role"],
                created_at=row["created_at"],
            )
            for row in rows
        ]
    )


@router.post("", response_model=TeamOut, status_code=201)
async def create_team(
    body: CreateTeamRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> TeamOut:
    """Create a new team, add caller as admin in Postgres, and sync OpenFGA."""
    slug = body.slug or _slugify(body.name)
    team_row = await container.postgres.create_team(
        name=body.name,
        slug=slug,
        creator_id=current_user["id"],
    )
    await container.openfga.write_team_membership(
        team_id=team_row["id"],
        user_id=current_user["id"],
        role="admin",
    )
    return TeamOut(
        id=team_row["id"],
        name=team_row["name"],
        slug=team_row["slug"],
        role="admin",
        created_at=team_row["created_at"],
    )


@router.post("/{id}/members", response_model=TeamMemberOut, status_code=201)
async def add_team_member(
    id: UUID,
    body: AddTeamMemberRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> TeamMemberOut:
    """Add an existing user to a team (admin only) and write the OpenFGA tuple."""
    team = await container.postgres.get_team_by_id(id)
    if team is None:
        raise AppError(
            status_code=404,
            code=ErrorCode.NOT_FOUND,
            message="Team not found.",
        )

    caller_membership = await container.postgres.get_team_membership(id, current_user["id"])
    if caller_membership is None or caller_membership["role"] != "admin":
        raise AppError(
            status_code=403,
            code=ErrorCode.FORBIDDEN,
            message="Only team admins may add members.",
        )

    target_user = await container.postgres.get_user_by_email(body.email.lower())
    if target_user is None:
        raise AppError(
            status_code=404,
            code=ErrorCode.NOT_FOUND,
            message="Target user not found.",
        )

    member_row = await container.postgres.add_team_member(
        team_id=id,
        user_id=target_user["id"],
        role=body.role,
    )
    await container.openfga.write_team_membership(
        team_id=id,
        user_id=target_user["id"],
        role=body.role,
    )
    await container.perm_cache.invalidate_team_user(
        team_id=id, user_id=target_user["id"]
    )
    return TeamMemberOut(
        team_id=member_row["team_id"],
        user_id=member_row["user_id"],
        email=member_row["email"],
        display_name=member_row["display_name"],
        role=member_row["role"],
    )
