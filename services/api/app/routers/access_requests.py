"""Access request submission, inbox/sent views, and owner approval decisions."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response

from app.core.errors import AppError, ErrorCode
from app.dependencies import ServiceContainer, get_container, get_current_user
from app.schemas.access_requests import (
    AccessRequestListResponse,
    AccessRequestOut,
    AccessRequestStatus,
    CreateAccessRequest,
    DecideAccessRequest,
)
from app.services.pep import PolicyEnforcementPoint

router = APIRouter(prefix="/api/v1/access-requests", tags=["access-requests"])


def _to_access_request_out(row: dict[str, Any]) -> AccessRequestOut:
    return AccessRequestOut(
        id=row["id"],
        doc_id=row["doc_id"],
        doc_title=row["doc_title"],
        team_id=row["team_id"],
        requester_id=row["requester_id"],
        requester_name=row["requester_name"],
        owner_id=row["owner_id"],
        owner_name=row["owner_name"],
        reason=row.get("reason"),
        status=row["status"],
        expires_at=row.get("expires_at"),
        decided_at=row.get("decided_at"),
        created_at=row["created_at"],
    )


@router.post("", response_model=AccessRequestOut)
async def create_access_request(
    body: CreateAccessRequest,
    response: Response,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> AccessRequestOut:
    """Create a pending access request or return existing PENDING row (deduplicated)."""
    pep = PolicyEnforcementPoint(postgres=container.postgres, openfga=container.openfga)
    doc = await pep.get_document_or_404(
        doc_id=body.doc_id, user_id=current_user["id"], require_owner=False
    )

    if doc["visibility"] == "private" and not doc["discoverable"] and doc["owner_id"] != current_user["id"]:
        raise AppError(
            status_code=404,
            code=ErrorCode.NOT_FOUND,
            message="Document not found.",
        )

    if doc["owner_id"] == current_user["id"]:
        raise AppError(
            status_code=409,
            code=ErrorCode.CONFLICT,
            message="Document owner already has full access.",
        )

    row, created = await container.postgres.create_access_request(
        doc_id=doc["id"],
        team_id=doc["team_id"],
        requester_id=current_user["id"],
        owner_id=doc["owner_id"],
        reason=body.reason,
    )
    response.status_code = 201 if created else 200

    if created:
        await container.redis.publish_notification(
            user_id=doc["owner_id"],
            event_type="access_request_created",
            data={
                "request_id": str(row["id"]),
                "doc_id": str(row["doc_id"]),
                "doc_title": row["doc_title"],
                "requester_id": str(row["requester_id"]),
                "requester_name": row["requester_name"],
                "reason": row.get("reason"),
                "created_at": row["created_at"].isoformat(),
            },
        )

    return _to_access_request_out(row)


@router.get("/inbox", response_model=AccessRequestListResponse, status_code=200)
async def get_inbox(
    team_id: UUID | None = Query(default=None),
    status: AccessRequestStatus | None = Query(default=None),
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> AccessRequestListResponse:
    """List incoming access requests owned by the caller."""
    rows = await container.postgres.list_access_requests_inbox(
        owner_id=current_user["id"], team_id=team_id, status=status
    )
    return AccessRequestListResponse(requests=[_to_access_request_out(r) for r in rows])


@router.get("/sent", response_model=AccessRequestListResponse, status_code=200)
async def get_sent(
    team_id: UUID | None = Query(default=None),
    status: AccessRequestStatus | None = Query(default=None),
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> AccessRequestListResponse:
    """List outgoing access requests submitted by the caller."""
    rows = await container.postgres.list_access_requests_sent(
        requester_id=current_user["id"], team_id=team_id, status=status
    )
    return AccessRequestListResponse(requests=[_to_access_request_out(r) for r in rows])


@router.post("/{id}/decide", response_model=AccessRequestOut, status_code=200)
async def decide_access_request(
    id: UUID,
    body: DecideAccessRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> AccessRequestOut:
    """Approve (permanent or TTL) or deny a pending access request."""
    req = await container.postgres.get_access_request_by_id(id)
    if req is None:
        raise AppError(
            status_code=404,
            code=ErrorCode.NOT_FOUND,
            message="Access request not found.",
        )

    if req["owner_id"] != current_user["id"]:
        raise AppError(
            status_code=403,
            code=ErrorCode.FORBIDDEN,
            message="Only the document owner may decide this access request.",
        )

    if req["status"] != "PENDING":
        raise AppError(
            status_code=409,
            code=ErrorCode.CONFLICT,
            message=f"Access request has already been decided ({req['status']}).",
        )

    now = datetime.now(UTC)
    if body.decision == "approve":
        decision_status = "APPROVED"
        expires_at = (
            now + timedelta(hours=body.expires_in_hours)
            if body.expires_in_hours is not None
            else None
        )
    else:
        decision_status = "DENIED"
        expires_at = None

    updated = await container.postgres.decide_access_request(
        request_id=id,
        decision_status=decision_status,
        expires_at=expires_at,
        decided_at=now,
    )
    if updated is None:
        raise AppError(
            status_code=409,
            code=ErrorCode.CONFLICT,
            message="Access request is no longer PENDING.",
        )

    if body.decision == "approve":
        await container.openfga.grant_approved_viewer(
            doc_id=req["doc_id"],
            user_id=req["requester_id"],
            expires_at=expires_at,
        )
        await container.perm_cache.invalidate_team_user(
            team_id=req["team_id"], user_id=req["requester_id"]
        )

    await container.redis.publish_notification(
        user_id=req["requester_id"],
        event_type="access_request_decided",
        data={
            "request_id": str(updated["id"]),
            "doc_id": str(updated["doc_id"]),
            "doc_title": updated["doc_title"],
            "status": updated["status"],
            "expires_at": updated["expires_at"].isoformat() if updated.get("expires_at") else None,
            "decided_at": updated["decided_at"].isoformat() if updated.get("decided_at") else now.isoformat(),
        },
    )
    return _to_access_request_out(updated)
