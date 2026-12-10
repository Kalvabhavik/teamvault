"""Pydantic schemas for access request & approval workflows."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

AccessRequestStatus = Literal["PENDING", "APPROVED", "DENIED", "EXPIRED", "REVOKED"]
AccessDecision = Literal["approve", "deny"]


class CreateAccessRequest(BaseModel):
    doc_id: UUID
    reason: str | None = Field(default=None, max_length=500)


class DecideAccessRequest(BaseModel):
    decision: AccessDecision
    expires_in_hours: int | None = Field(default=None, ge=1)


class AccessRequestOut(BaseModel):
    id: UUID
    doc_id: UUID
    doc_title: str
    team_id: UUID
    requester_id: UUID
    requester_name: str
    owner_id: UUID
    owner_name: str
    reason: str | None = None
    status: AccessRequestStatus
    expires_at: datetime | None = None
    decided_at: datetime | None = None
    created_at: datetime


class AccessRequestListResponse(BaseModel):
    requests: list[AccessRequestOut]
