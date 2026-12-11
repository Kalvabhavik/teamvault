"""Innovation Feed router: cross-team publishing, vector adoption, likes, and comments."""

from __future__ import annotations

import logging
from typing import Any, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Query

from app.core.errors import AppError, ErrorCode
from app.dependencies import ServiceContainer, get_container, get_current_user
from app.routers.documents import _to_document_out
from app.schemas.feed import (
    AdoptFeedPostRequest,
    AdoptFeedPostResponse,
    CreateFeedCommentRequest,
    CreateFeedPostRequest,
    FeedCommentListResponse,
    FeedCommentOut,
    FeedLikeResponse,
    FeedPostListResponse,
    FeedPostOut,
)
from app.services.pep import PolicyEnforcementPoint

logger = logging.getLogger("teamvault.feed")

router = APIRouter(prefix="/api/v1/feed", tags=["feed"])


def _to_feed_post_out(row: dict[str, Any]) -> FeedPostOut:
    return FeedPostOut(
        id=row["id"],
        team_id=row["team_id"],
        team_name=row.get("team_name") or "",
        author_id=row["author_id"],
        author_name=row.get("author_name") or "",
        source_doc_id=row.get("source_doc_id"),
        source_doc_title=row.get("source_doc_title"),
        source_doc_visibility=row.get("source_doc_visibility"),
        title=row["title"],
        summary=row["summary"],
        tags=list(row.get("tags") or []),
        scope=row["scope"],
        like_count=int(row.get("like_count") or 0),
        comment_count=int(row.get("comment_count") or 0),
        adoption_count=int(row.get("adoption_count") or 0),
        liked_by_me=bool(row.get("liked_by_me", False)),
        adopted_by_active_team=bool(row.get("adopted_by_active_team", False)),
        created_at=row["created_at"],
    )


def _to_comment_out(row: dict[str, Any]) -> FeedCommentOut:
    return FeedCommentOut(
        id=row["id"],
        post_id=row["post_id"],
        author_id=row["author_id"],
        author_name=row.get("author_name") or "",
        parent_comment_id=row.get("parent_comment_id"),
        body=row["body"],
        created_at=row["created_at"],
    )


async def _require_post_visible(
    *,
    post_id: UUID,
    user_id: UUID,
    container: ServiceContainer,
    active_team_id: UUID | None = None,
) -> dict[str, Any]:
    post = await container.postgres.get_feed_post_by_id(
        post_id=post_id, viewer_user_id=user_id, active_team_id=active_team_id
    )
    if post is None:
        raise AppError(
            status_code=404,
            code=ErrorCode.NOT_FOUND,
            message="Innovation post not found.",
        )
    if post["scope"] == "team_only":
        membership = await container.postgres.get_team_membership(
            post["team_id"], user_id
        )
        if membership is None:
            raise AppError(
                status_code=404,
                code=ErrorCode.NOT_FOUND,
                message="Innovation post not found.",
            )
    return post


@router.get("/posts", response_model=FeedPostListResponse)
async def list_feed_posts(
    team_id: UUID = Query(...),
    scope: Literal["all", "cross_team", "team_only"] = Query(default="all"),
    tag: str | None = Query(default=None),
    search: str | None = Query(default=None),
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> FeedPostListResponse:
    """List global cross-team innovations and active-team-only innovations."""
    pep = PolicyEnforcementPoint(postgres=container.postgres, openfga=container.openfga)
    await pep.require_team_member(team_id=team_id, user_id=current_user["id"])

    rows, total = await container.postgres.list_feed_posts(
        active_team_id=team_id,
        viewer_user_id=current_user["id"],
        scope=scope,
        tag=tag.strip() if tag and tag.strip() else None,
        search=search.strip() if search and search.strip() else None,
        limit=limit,
        offset=offset,
    )
    return FeedPostListResponse(
        posts=[_to_feed_post_out(r) for r in rows],
        total=total,
    )


@router.post("/posts", response_model=FeedPostOut, status_code=201)
async def create_feed_post(
    body: CreateFeedPostRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> FeedPostOut:
    """Publish an innovation post (rejects private docs on cross_team posts)."""
    pep = PolicyEnforcementPoint(postgres=container.postgres, openfga=container.openfga)
    await pep.require_team_member(team_id=body.team_id, user_id=current_user["id"])

    clean_tags: list[str] = []
    seen_tags: set[str] = set()
    for raw_tag in body.tags:
        t = raw_tag.strip()
        if t and t.lower() not in seen_tags:
            seen_tags.add(t.lower())
            clean_tags.append(t[:32])

    if body.source_doc_id is not None:
        doc = await container.postgres.get_document_by_id(body.source_doc_id)
        if doc is None or doc["team_id"] != body.team_id:
            raise AppError(
                status_code=404,
                code=ErrorCode.NOT_FOUND,
                message="Attached document not found in this team.",
            )
        can_view = await container.openfga.check_document_viewer(
            user_id=current_user["id"], doc_id=body.source_doc_id
        )
        if not can_view:
            raise AppError(
                status_code=404 if not doc["discoverable"] else 403,
                code=ErrorCode.NOT_FOUND if not doc["discoverable"] else ErrorCode.FORBIDDEN,
                message=(
                    "Attached document not found in this team."
                    if not doc["discoverable"]
                    else "You do not have permission to share this document."
                ),
            )
        if body.scope == "cross_team" and doc["visibility"] != "public":
            raise AppError(
                status_code=403,
                code=ErrorCode.FORBIDDEN,
                message="Private documents cannot be attached to cross-team public posts. Switch the document to Public or choose Team-Only scope.",
            )
        if doc["status"] != "READY":
            raise AppError(
                status_code=422,
                code=ErrorCode.VALIDATION_ERROR,
                message="Only indexed (READY) documents can be attached to an innovation post.",
            )

    created = await container.postgres.create_feed_post(
        team_id=body.team_id,
        author_id=current_user["id"],
        source_doc_id=body.source_doc_id,
        title=body.title.strip(),
        summary=body.summary.strip(),
        tags=clean_tags,
        scope=body.scope,
    )

    member_ids = await container.postgres.list_team_member_ids(body.team_id)
    for member_id in member_ids:
        await container.redis.publish_notification(
            user_id=member_id,
            event_type="feed_post_created",
            data={
                "post_id": str(created["id"]),
                "team_id": str(body.team_id),
                "team_name": created.get("team_name") or "",
                "author_name": created.get("author_name") or "",
                "title": created["title"],
                "scope": created["scope"],
            },
        )

    return _to_feed_post_out(created)


@router.post("/posts/{id}/adopt", response_model=AdoptFeedPostResponse, status_code=202)
async def adopt_feed_post_document(
    id: UUID,
    body: AdoptFeedPostRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> AdoptFeedPostResponse:
    """Clone a post's public document into caller's target team Vector DB via Outbox."""
    pep = PolicyEnforcementPoint(postgres=container.postgres, openfga=container.openfga)
    await pep.require_team_member(
        team_id=body.target_team_id, user_id=current_user["id"]
    )

    post = await _require_post_visible(
        post_id=id,
        user_id=current_user["id"],
        container=container,
        active_team_id=body.target_team_id,
    )
    if post.get("source_doc_id") is None:
        raise AppError(
            status_code=422,
            code=ErrorCode.VALIDATION_ERROR,
            message="This innovation post does not have an attached document to adopt.",
        )

    source_doc = await container.postgres.get_document_by_id(post["source_doc_id"])
    if source_doc is None:
        raise AppError(
            status_code=404,
            code=ErrorCode.NOT_FOUND,
            message="Source document no longer exists.",
        )
    if post["scope"] == "cross_team" and source_doc["visibility"] != "public":
        raise AppError(
            status_code=403,
            code=ErrorCode.FORBIDDEN,
            message="Private documents cannot be adopted across teams.",
        )

    new_doc_id = uuid4()
    idempotency_key = f"adopt:{new_doc_id}:{source_doc['sha256']}"
    adopted_doc, adoption_count, deduplicated = (
        await container.postgres.adopt_feed_post_with_outbox(
            post_id=id,
            source_doc=source_doc,
            target_team_id=body.target_team_id,
            adopter_id=current_user["id"],
            visibility=body.visibility,
            new_doc_id=new_doc_id,
            idempotency_key=idempotency_key,
        )
    )

    if not deduplicated and post["author_id"] != current_user["id"]:
        await container.redis.publish_notification(
            user_id=post["author_id"],
            event_type="feed_post_adopted",
            data={
                "post_id": str(id),
                "adopted_doc_id": str(adopted_doc["id"]),
                "target_team_id": str(body.target_team_id),
                "adopter_name": current_user.get("display_name") or "",
            },
        )

    return AdoptFeedPostResponse(
        post_id=id,
        adoption_count=adoption_count,
        document=_to_document_out(adopted_doc),
        deduplicated=deduplicated,
    )


@router.post("/posts/{id}/like", response_model=FeedLikeResponse)
async def toggle_feed_like(
    id: UUID,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> FeedLikeResponse:
    """Toggle idempotent like on an innovation post."""
    await container.rate_limiter.enforce(
        key=f"api:{current_user['id']}",
        limit=container.settings.rate_limit_api_requests,
        window_seconds=container.settings.rate_limit_api_window_seconds,
    )
    await _require_post_visible(post_id=id, user_id=current_user["id"], container=container)
    result = await container.postgres.toggle_feed_like(
        post_id=id, user_id=current_user["id"]
    )
    if result is None:
        raise AppError(
            status_code=404,
            code=ErrorCode.NOT_FOUND,
            message="Innovation post not found.",
        )
    liked, like_count = result
    return FeedLikeResponse(post_id=id, liked=liked, like_count=like_count)


@router.get("/posts/{id}/comments", response_model=FeedCommentListResponse)
async def list_feed_comments(
    id: UUID,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> FeedCommentListResponse:
    """List chronological comments for an innovation post."""
    await _require_post_visible(post_id=id, user_id=current_user["id"], container=container)
    rows = await container.postgres.list_feed_comments(post_id=id)
    return FeedCommentListResponse(comments=[_to_comment_out(r) for r in rows])


@router.post("/posts/{id}/comments", response_model=FeedCommentOut, status_code=201)
async def create_feed_comment(
    id: UUID,
    body: CreateFeedCommentRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> FeedCommentOut:
    """Add a comment or threaded reply to an innovation post."""
    await container.rate_limiter.enforce(
        key=f"api:{current_user['id']}",
        limit=container.settings.rate_limit_api_requests,
        window_seconds=container.settings.rate_limit_api_window_seconds,
    )
    post = await _require_post_visible(
        post_id=id, user_id=current_user["id"], container=container
    )
    created = await container.postgres.create_feed_comment(
        post_id=id,
        author_id=current_user["id"],
        body=body.body.strip(),
        parent_comment_id=body.parent_comment_id,
    )
    if created is None:
        raise AppError(
            status_code=404,
            code=ErrorCode.NOT_FOUND,
            message="Innovation post or parent comment not found.",
        )

    if post["author_id"] != current_user["id"]:
        await container.redis.publish_notification(
            user_id=post["author_id"],
            event_type="feed_comment_created",
            data={
                "post_id": str(id),
                "comment_id": str(created["id"]),
                "author_name": created.get("author_name") or "",
                "body": created["body"][:200],
            },
        )

    return _to_comment_out(created)
