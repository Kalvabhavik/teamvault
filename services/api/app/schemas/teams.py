"""Pydantic schemas for team management endpoints."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field

TeamRole = Literal["admin", "member"]


class CreateTeamRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    slug: str | None = Field(
        default=None,
        pattern=r"^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$",
    )


class TeamOut(BaseModel):
    id: UUID
    name: str
    slug: str
    role: TeamRole
    created_at: datetime


class TeamListResponse(BaseModel):
    teams: list[TeamOut]


class AddTeamMemberRequest(BaseModel):
    email: EmailStr
    role: TeamRole


class TeamMemberOut(BaseModel):
    team_id: UUID
    user_id: UUID
    email: EmailStr
    display_name: str
    role: TeamRole
