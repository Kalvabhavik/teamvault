"""Pydantic schemas for persistent ChatGPT-style conversations and multi-turn messages."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field

MessageRole = Literal["user", "assistant"]


class ChatHistoryTurn(BaseModel):
    role: MessageRole
    content: str = Field(min_length=1, max_length=12000)


class CreateConversationRequest(BaseModel):
    team_id: UUID
    title: str = Field(default="New Chat", min_length=1, max_length=120)


class RenameConversationRequest(BaseModel):
    title: str = Field(min_length=1, max_length=120)


class ConversationOut(BaseModel):
    id: UUID
    team_id: UUID
    user_id: UUID
    title: str
    created_at: datetime
    updated_at: datetime


class ConversationListResponse(BaseModel):
    conversations: list[ConversationOut]


class AppendConversationMessageRequest(BaseModel):
    role: MessageRole
    content: str = Field(min_length=0, max_length=32000)
    citations: list[dict[str, Any]] = Field(default_factory=list)
    locked_documents: list[dict[str, Any]] = Field(default_factory=list)
    crag_meta: dict[str, Any] | None = None


class ConversationMessageOut(BaseModel):
    id: UUID
    conversation_id: UUID
    role: MessageRole
    content: str
    citations: list[dict[str, Any]] = Field(default_factory=list)
    locked_documents: list[dict[str, Any]] = Field(default_factory=list)
    crag_meta: dict[str, Any] | None = None
    created_at: datetime


class ConversationDetailResponse(BaseModel):
    conversation: ConversationOut
    messages: list[ConversationMessageOut]
