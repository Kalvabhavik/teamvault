"""Pydantic schemas for Q&A requests and SSE event payloads."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.conversations import ChatHistoryTurn

QAStage = Literal[
    "decomposing",
    "authorizing",
    "retrieving",
    "reranking",
    "grading",
    "rewriting",
    "synthesizing",
]
CRAGGrade = Literal["CORRECT", "AMBIGUOUS", "INSUFFICIENT"]
LockedRequestStatus = Literal["NONE", "PENDING", "APPROVED", "DENIED"]


class QAQueryRequest(BaseModel):
    team_id: UUID
    query: str = Field(min_length=1, max_length=4000)
    top_k: int = Field(default=6, ge=1, le=20)
    conversation_id: UUID | None = None
    history: list[ChatHistoryTurn] = Field(default_factory=list, max_length=20)


class StatusEventPayload(BaseModel):
    stage: QAStage
    message: str


class TokenEventPayload(BaseModel):
    text: str


class CitationOut(BaseModel):
    doc_id: str
    title: str
    chunk_id: str
    page_number: int
    section_title: str
    snippet: str
    score: float


class CitationsEventPayload(BaseModel):
    citations: list[CitationOut]


class LockedDocumentOut(BaseModel):
    doc_id: str
    title: str
    owner_id: str
    owner_name: str
    request_status: LockedRequestStatus


class LockedDocumentsEventPayload(BaseModel):
    locked_documents: list[LockedDocumentOut]


class CRAGMetaOut(BaseModel):
    grade: CRAGGrade
    rewritten_query: str | None = None
    allowed_doc_count: int
    retrieved_chunk_count: int
    reranked_chunk_count: int
    latency_ms: int
    trace_id: str


class DoneEventPayload(BaseModel):
    query_id: str
    finished_at: datetime
