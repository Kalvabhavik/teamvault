"""Pydantic schemas for document upload, listing, visibility, and status."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel

DocumentVisibility = Literal["public", "private"]
DocumentStatus = Literal["PENDING", "INDEXING", "READY", "FAILED"]


class DocumentOut(BaseModel):
    id: UUID
    team_id: UUID
    owner_id: UUID
    owner_name: str
    title: str
    filename: str
    content_type: str = "application/pdf"
    file_size_bytes: int = 0
    visibility: DocumentVisibility
    discoverable: bool
    status: DocumentStatus
    sha256: str
    page_count: int | None = None
    chunk_count: int = 0
    error_message: str | None = None
    created_at: datetime
    updated_at: datetime


class DocumentUploadResponse(DocumentOut):
    deduplicated: bool


class DocumentListResponse(BaseModel):
    documents: list[DocumentOut]
    total: int


class UpdateVisibilityRequest(BaseModel):
    visibility: DocumentVisibility
    discoverable: bool


class DocumentStatusResponse(BaseModel):
    id: UUID
    status: DocumentStatus
    page_count: int | None = None
    chunk_count: int = 0
    error_message: str | None = None
    updated_at: datetime
