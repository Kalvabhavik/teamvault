"""Document upload (MinIO + Transactional Outbox), listing, visibility, and status."""

from __future__ import annotations

import hashlib
import logging
import re
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile

from app.core.errors import AppError, ErrorCode
from app.dependencies import ServiceContainer, get_container, get_current_user
from app.schemas.documents import (
    DocumentListResponse,
    DocumentOut,
    DocumentStatus,
    DocumentStatusResponse,
    DocumentUploadResponse,
    DocumentVisibility,
    UpdateVisibilityRequest,
)
from app.services.pep import PolicyEnforcementPoint

logger = logging.getLogger("teamvault.documents")

router = APIRouter(prefix="/api/v1/documents", tags=["documents"])

_SAFE_FILENAME_RE = re.compile(r"[^a-zA-Z0-9._-]+")


def _to_document_out(row: dict[str, Any]) -> DocumentOut:
    return DocumentOut(
        id=row["id"],
        team_id=row["team_id"],
        owner_id=row["owner_id"],
        owner_name=row.get("owner_name") or "",
        title=row["title"],
        filename=row["filename"],
        content_type=row.get("content_type") or "application/pdf",
        file_size_bytes=int(row.get("file_size_bytes") or 0),
        visibility=row["visibility"],
        discoverable=bool(row["discoverable"]),
        status=row["status"],
        sha256=row["sha256"],
        page_count=row.get("page_count"),
        chunk_count=int(row.get("chunk_count") or 0),
        error_message=row.get("error_message"),
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _sanitize_filename(filename: str | None) -> str:
    base = Path(filename or "document.bin").name
    cleaned = _SAFE_FILENAME_RE.sub("_", base).strip("._")
    return cleaned or "document.bin"


@router.post("/upload", response_model=DocumentUploadResponse, status_code=202)
async def upload_document(
    file: UploadFile = File(...),
    team_id: UUID = Form(...),
    visibility: DocumentVisibility = Form(...),
    title: str | None = Form(default=None),
    discoverable: bool = Form(default=False),
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> DocumentUploadResponse:
    """Stream file to MinIO and atomically insert document + outbox_event in Postgres."""
    pep = PolicyEnforcementPoint(postgres=container.postgres, openfga=container.openfga)
    await pep.require_team_member(team_id=team_id, user_id=current_user["id"])

    raw_bytes = await file.read()
    if not raw_bytes:
        raise AppError(
            status_code=422,
            code=ErrorCode.VALIDATION_ERROR,
            message="Uploaded file must not be empty.",
        )
    if len(raw_bytes) > container.settings.max_upload_bytes:
        raise AppError(
            status_code=422,
            code=ErrorCode.VALIDATION_ERROR,
            message=f"File exceeds maximum allowed size of {container.settings.max_upload_bytes} bytes.",
        )

    sha256 = hashlib.sha256(raw_bytes).hexdigest()

    # Security invariant #2: deduplicate strictly within (team_id, owner_id, sha256)
    existing = await container.postgres.get_document_by_team_owner_sha256(
        team_id=team_id,
        owner_id=current_user["id"],
        sha256=sha256,
    )
    if existing is not None:
        out = _to_document_out(existing)
        return DocumentUploadResponse(**out.model_dump(), deduplicated=True)

    safe_name = _sanitize_filename(file.filename)
    doc_id = uuid4()
    resolved_title = (title or "").strip() or (Path(file.filename or safe_name).name)
    if len(resolved_title) > 255:
        resolved_title = resolved_title[:255]
    content_type = file.content_type or "application/octet-stream"
    file_key = f"{team_id}/{doc_id}/{safe_name}"
    idempotency_key = f"ingest:{doc_id}:{sha256}"

    # 1. Object Storage First
    await container.minio.upload_bytes(
        file_key=file_key,
        data=raw_bytes,
        content_type=content_type,
    )

    # 2. Atomic PostgreSQL Document + Outbox Commit
    doc_row = await container.postgres.create_document_with_outbox(
        doc_id=doc_id,
        team_id=team_id,
        owner_id=current_user["id"],
        title=resolved_title,
        filename=safe_name,
        content_type=content_type,
        file_size_bytes=len(raw_bytes),
        file_key=file_key,
        sha256=sha256,
        visibility=visibility,
        discoverable=bool(discoverable) if visibility == "private" else False,
        idempotency_key=idempotency_key,
    )

    # 3. Best-effort immediate OpenFGA initial tuple write (worker also enforces idempotently)
    try:
        await container.openfga.write_document_initial_tuples(
            doc_id=doc_id,
            team_id=team_id,
            owner_id=current_user["id"],
            visibility=visibility,
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning("Immediate OpenFGA tuple write deferred to worker: %s", exc)

    out = _to_document_out(doc_row)
    return DocumentUploadResponse(**out.model_dump(), deduplicated=False)


@router.get("", response_model=DocumentListResponse, status_code=200)
async def list_documents(
    team_id: UUID = Query(...),
    visibility: DocumentVisibility | None = Query(default=None),
    status: DocumentStatus | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> DocumentListResponse:
    """List documents visible to caller plus discoverable private document metadata."""
    pep = PolicyEnforcementPoint(postgres=container.postgres, openfga=container.openfga)
    await pep.require_team_member(team_id=team_id, user_id=current_user["id"])

    approved_doc_ids = await container.openfga.list_viewable_documents(
        user_id=current_user["id"]
    )
    rows, total = await container.postgres.list_documents_for_user(
        team_id=team_id,
        user_id=current_user["id"],
        approved_doc_ids=approved_doc_ids,
        visibility=visibility,
        status=status,
        limit=limit,
        offset=offset,
    )
    return DocumentListResponse(
        documents=[_to_document_out(row) for row in rows],
        total=total,
    )


@router.patch("/{id}/visibility", response_model=DocumentOut, status_code=200)
async def update_visibility(
    id: UUID,
    body: UpdateVisibilityRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> DocumentOut:
    """Update document visibility & discoverable across Postgres, OpenFGA, Qdrant, Neo4j."""
    pep = PolicyEnforcementPoint(postgres=container.postgres, openfga=container.openfga)
    doc = await pep.get_document_or_404(
        doc_id=id, user_id=current_user["id"], require_owner=True
    )

    effective_discoverable = bool(body.discoverable) if body.visibility == "private" else False
    updated = await container.postgres.update_document_visibility(
        doc_id=id,
        visibility=body.visibility,
        discoverable=effective_discoverable,
    )
    assert updated is not None

    await container.openfga.set_document_public_visibility(
        doc_id=id,
        team_id=doc["team_id"],
        is_public=(body.visibility == "public"),
    )
    await container.qdrant.update_document_visibility(
        doc_id=id,
        visibility=body.visibility,
        discoverable=effective_discoverable,
    )
    await container.neo4j.update_document_visibility(
        doc_id=id,
        visibility=body.visibility,
    )
    await container.perm_cache.invalidate_team_user(team_id=doc["team_id"])
    return _to_document_out(updated)


@router.get("/{id}/status", response_model=DocumentStatusResponse, status_code=200)
async def get_document_status(
    id: UUID,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> DocumentStatusResponse:
    """Return ingestion status for a document visible or discoverable to the caller."""
    pep = PolicyEnforcementPoint(postgres=container.postgres, openfga=container.openfga)
    doc = await pep.get_document_or_404(
        doc_id=id, user_id=current_user["id"], require_owner=False
    )
    return DocumentStatusResponse(
        id=doc["id"],
        status=doc["status"],
        page_count=doc.get("page_count"),
        chunk_count=int(doc.get("chunk_count") or 0),
        error_message=doc.get("error_message"),
        updated_at=doc["updated_at"],
    )
