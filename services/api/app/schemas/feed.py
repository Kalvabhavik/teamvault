"""Pydantic schemas for Innovation Feed posts, vector adoption, likes, and comments."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.schemas.documents import DocumentOut, DocumentVisibility

FeedScope = Literal["cross_team", "team_only"]


class CreateFeedPostRequest(BaseModel):
    team_id: UUID
    title: str = Field(min_length=1, max_length=200)
    summary: str = Field(min_length=1, max_length=4000)
    tags: list[str] = Field(default_factory=list, max_length=10)
    scope: FeedScope = "cross_team"
    source_doc_id: UUID | None = None


class FeedPostOut(BaseModel):
    id: UUID
    team_id: UUID
    team_name: str
    author_id: UUID
    author_name: str
    source_doc_id: UUID | None = None
    source_doc_title: str | None = None
    source_doc_visibility: DocumentVisibility | None = None
    title: str
    summary: str
    tags: list[str]
    scope: FeedScope
    like_count: int = 0
    comment_count: int = 0
    adoption_count: int = 0
    liked_by_me: bool = False
    adopted_by_active_team: bool = False
    created_at: datetime


class FeedPostListResponse(BaseModel):
    posts: list[FeedPostOut]
    total: int


class AdoptFeedPostRequest(BaseModel):
    target_team_id: UUID
    visibility: DocumentVisibility = "public"


class AdoptFeedPostResponse(BaseModel):
    post_id: UUID
    adoption_count: int
    document: DocumentOut
    deduplicated: bool = False


class FeedLikeResponse(BaseModel):
    post_id: UUID
    liked: bool
    like_count: int


class CreateFeedCommentRequest(BaseModel):
    body: str = Field(min_length=1, max_length=2000)
    parent_comment_id: UUID | None = None


class FeedCommentOut(BaseModel):
    id: UUID
    post_id: UUID
    author_id: UUID
    author_name: str
    parent_comment_id: UUID | None = None
    body: str
    created_at: datetime


class FeedCommentListResponse(BaseModel):
    comments: list[FeedCommentOut]
