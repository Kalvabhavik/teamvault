"""High-fidelity in-memory test doubles for API unit & integration testing without Docker."""

from __future__ import annotations

import asyncio
import math
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from app.core.errors import AppError, ErrorCode
from app.core.rate_limit import InMemoryRateLimiterBackend


def _cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b, strict=False))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0 or nb == 0:
        return 0.0
    return dot / (na * nb)


class FakePostgresStore:
    """In-memory PostgreSQL faithful to 001_init.sql constraints and queries."""

    def __init__(self) -> None:
        self.users: dict[UUID, dict[str, Any]] = {}
        self.teams: dict[UUID, dict[str, Any]] = {}
        self.memberships: dict[tuple[UUID, UUID], dict[str, Any]] = {}
        self.documents: dict[UUID, dict[str, Any]] = {}
        self.outbox_events: list[dict[str, Any]] = []
        self.access_requests: dict[UUID, dict[str, Any]] = {}
        self.feed_posts: dict[UUID, dict[str, Any]] = {}
        self.feed_likes: set[tuple[UUID, UUID]] = set()
        self.feed_comments: list[dict[str, Any]] = []
        self.conversations: dict[UUID, dict[str, Any]] = {}
        self.conversation_messages: list[dict[str, Any]] = []

    async def get_user_by_email(self, email: str) -> dict[str, Any] | None:
        lower = email.lower()
        for u in self.users.values():
            if u["email"].lower() == lower:
                return dict(u)
        return None

    async def get_user_by_id(self, user_id: UUID) -> dict[str, Any] | None:
        u = self.users.get(user_id)
        return dict(u) if u else None

    async def create_user(
        self, *, email: str, password_hash: str, display_name: str
    ) -> dict[str, Any]:
        if await self.get_user_by_email(email):
            raise AppError(
                status_code=409,
                code=ErrorCode.CONFLICT,
                message="An account with this email already exists.",
            )
        now = datetime.now(UTC)
        uid = uuid4()
        row = {
            "id": uid,
            "email": email.lower(),
            "password_hash": password_hash,
            "display_name": display_name.strip(),
            "created_at": now,
            "updated_at": now,
        }
        self.users[uid] = row
        return dict(row)

    async def list_user_teams(self, user_id: UUID) -> list[dict[str, Any]]:
        out = []
        for (tid, uid), mem in self.memberships.items():
            if uid == user_id and tid in self.teams:
                t = self.teams[tid]
                out.append(
                    {
                        "id": t["id"],
                        "name": t["name"],
                        "slug": t["slug"],
                        "role": mem["role"],
                        "created_at": t["created_at"],
                    }
                )
        out.sort(key=lambda x: x["created_at"])
        return out

    async def create_team(
        self, *, name: str, slug: str, creator_id: UUID
    ) -> dict[str, Any]:
        for t in self.teams.values():
            if t["slug"] == slug:
                raise AppError(
                    status_code=409,
                    code=ErrorCode.CONFLICT,
                    message="A team with this slug already exists.",
                )
        now = datetime.now(UTC)
        tid = uuid4()
        team = {
            "id": tid,
            "name": name.strip(),
            "slug": slug,
            "created_by": creator_id,
            "created_at": now,
        }
        self.teams[tid] = team
        self.memberships[(tid, creator_id)] = {
            "team_id": tid,
            "user_id": creator_id,
            "role": "admin",
            "created_at": now,
        }
        return {**team, "role": "admin"}

    async def get_team_by_id(self, team_id: UUID) -> dict[str, Any] | None:
        t = self.teams.get(team_id)
        return dict(t) if t else None

    async def get_team_membership(
        self, team_id: UUID, user_id: UUID
    ) -> dict[str, Any] | None:
        m = self.memberships.get((team_id, user_id))
        return dict(m) if m else None

    async def add_team_member(
        self, *, team_id: UUID, user_id: UUID, role: str
    ) -> dict[str, Any]:
        if (team_id, user_id) in self.memberships:
            raise AppError(
                status_code=409,
                code=ErrorCode.CONFLICT,
                message="User is already a member of this team.",
            )
        now = datetime.now(UTC)
        self.memberships[(team_id, user_id)] = {
            "team_id": team_id,
            "user_id": user_id,
            "role": role,
            "created_at": now,
        }
        u = self.users[user_id]
        return {
            "team_id": team_id,
            "user_id": user_id,
            "email": u["email"],
            "display_name": u["display_name"],
            "role": role,
        }

    def _enrich_doc(self, doc: dict[str, Any]) -> dict[str, Any]:
        owner = self.users.get(doc["owner_id"], {})
        return {**doc, "owner_name": owner.get("display_name", "")}

    async def get_document_by_id(self, doc_id: UUID) -> dict[str, Any] | None:
        d = self.documents.get(doc_id)
        return self._enrich_doc(d) if d else None

    async def get_document_by_team_owner_sha256(
        self, *, team_id: UUID, owner_id: UUID, sha256: str
    ) -> dict[str, Any] | None:
        for d in self.documents.values():
            if d["team_id"] == team_id and d["owner_id"] == owner_id and d["sha256"] == sha256:
                return self._enrich_doc(d)
        return None

    async def create_document_with_outbox(
        self,
        *,
        doc_id: UUID,
        team_id: UUID,
        owner_id: UUID,
        title: str,
        filename: str,
        content_type: str,
        file_size_bytes: int,
        file_key: str,
        sha256: str,
        visibility: str,
        discoverable: bool,
        idempotency_key: str,
    ) -> dict[str, Any]:
        if await self.get_document_by_team_owner_sha256(
            team_id=team_id, owner_id=owner_id, sha256=sha256
        ):
            raise AppError(
                status_code=409,
                code=ErrorCode.CONFLICT,
                message="Duplicate document upload detected.",
            )
        now = datetime.now(UTC)
        doc = {
            "id": doc_id,
            "team_id": team_id,
            "owner_id": owner_id,
            "title": title,
            "filename": filename,
            "content_type": content_type,
            "file_size_bytes": file_size_bytes,
            "file_key": file_key,
            "sha256": sha256,
            "visibility": visibility,
            "discoverable": discoverable,
            "status": "PENDING",
            "error_message": None,
            "page_count": None,
            "chunk_count": 0,
            "created_at": now,
            "updated_at": now,
        }
        self.documents[doc_id] = doc
        self.outbox_events.append(
            {
                "id": uuid4(),
                "aggregate_type": "document",
                "aggregate_id": doc_id,
                "event_type": "document.uploaded",
                "payload_json": {
                    "doc_id": str(doc_id),
                    "team_id": str(team_id),
                    "owner_id": str(owner_id),
                    "title": title,
                    "filename": filename,
                    "content_type": content_type,
                    "file_key": file_key,
                    "sha256": sha256,
                    "visibility": visibility,
                    "discoverable": discoverable,
                },
                "idempotency_key": idempotency_key,
                "status": "PENDING",
                "processed_at": None,
                "retry_count": 0,
                "created_at": now,
            }
        )
        return self._enrich_doc(doc)

    async def list_documents_for_user(
        self,
        *,
        team_id: UUID,
        user_id: UUID,
        approved_doc_ids: set[UUID],
        visibility: str | None = None,
        status: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[dict[str, Any]], int]:
        matched = []
        for d in self.documents.values():
            if d["team_id"] != team_id:
                continue
            allowed = (
                d["visibility"] == "public"
                or d["owner_id"] == user_id
                or d["id"] in approved_doc_ids
                or (d["visibility"] == "private" and bool(d["discoverable"]))
            )
            if not allowed:
                continue
            if visibility is not None and d["visibility"] != visibility:
                continue
            if status is not None and d["status"] != status:
                continue
            matched.append(self._enrich_doc(d))
        matched.sort(key=lambda x: x["created_at"], reverse=True)
        return matched[offset : offset + limit], len(matched)

    async def update_document_visibility(
        self, *, doc_id: UUID, visibility: str, discoverable: bool
    ) -> dict[str, Any] | None:
        d = self.documents.get(doc_id)
        if not d:
            return None
        d["visibility"] = visibility
        d["discoverable"] = discoverable
        d["updated_at"] = datetime.now(UTC)
        return self._enrich_doc(d)

    async def get_ready_team_doc_ids(self, team_id: UUID) -> set[UUID]:
        return {
            d["id"]
            for d in self.documents.values()
            if d["team_id"] == team_id and d["status"] == "READY"
        }

    async def get_discoverable_docs_metadata(
        self, *, team_id: UUID, doc_ids: list[UUID], requester_id: UUID
    ) -> list[dict[str, Any]]:
        now = datetime.now(UTC)
        out = []
        id_set = set(doc_ids)
        for d in self.documents.values():
            if (
                d["team_id"] == team_id
                and d["id"] in id_set
                and d["visibility"] == "private"
                and d["discoverable"]
                and d["owner_id"] != requester_id
            ):
                reqs = [
                    r
                    for r in self.access_requests.values()
                    if r["doc_id"] == d["id"] and r["requester_id"] == requester_id
                ]
                reqs.sort(key=lambda r: r["created_at"], reverse=True)
                req_status = "NONE"
                if reqs:
                    latest = reqs[0]
                    if latest["status"] in ("EXPIRED", "REVOKED") or (
                        latest["status"] == "APPROVED"
                        and latest["expires_at"] is not None
                        and latest["expires_at"] <= now
                    ):
                        req_status = "NONE"
                    else:
                        req_status = latest["status"]
                owner = self.users.get(d["owner_id"], {})
                out.append(
                    {
                        "doc_id": d["id"],
                        "title": d["title"],
                        "owner_id": d["owner_id"],
                        "owner_name": owner.get("display_name", ""),
                        "request_status": req_status,
                    }
                )
        return out

    def _enrich_req(self, req: dict[str, Any]) -> dict[str, Any]:
        doc = self.documents.get(req["doc_id"], {})
        requester = self.users.get(req["requester_id"], {})
        owner = self.users.get(req["owner_id"], {})
        return {
            **req,
            "doc_title": doc.get("title", ""),
            "requester_name": requester.get("display_name", ""),
            "owner_name": owner.get("display_name", ""),
        }

    async def create_access_request(
        self,
        *,
        doc_id: UUID,
        team_id: UUID,
        requester_id: UUID,
        owner_id: UUID,
        reason: str | None,
    ) -> tuple[dict[str, Any], bool]:
        for r in self.access_requests.values():
            if (
                r["doc_id"] == doc_id
                and r["requester_id"] == requester_id
                and r["status"] == "PENDING"
            ):
                return self._enrich_req(r), False

        rid = uuid4()
        now = datetime.now(UTC)
        row = {
            "id": rid,
            "doc_id": doc_id,
            "team_id": team_id,
            "requester_id": requester_id,
            "owner_id": owner_id,
            "reason": reason,
            "status": "PENDING",
            "expires_at": None,
            "decided_at": None,
            "created_at": now,
        }
        self.access_requests[rid] = row
        return self._enrich_req(row), True

    async def get_access_request_by_id(self, request_id: UUID) -> dict[str, Any] | None:
        r = self.access_requests.get(request_id)
        return self._enrich_req(r) if r else None

    async def list_access_requests_inbox(
        self, *, owner_id: UUID, team_id: UUID | None = None, status: str | None = None
    ) -> list[dict[str, Any]]:
        rows = [
            self._enrich_req(r)
            for r in self.access_requests.values()
            if r["owner_id"] == owner_id
            and (team_id is None or r["team_id"] == team_id)
            and (status is None or r["status"] == status)
        ]
        rows.sort(key=lambda x: x["created_at"], reverse=True)
        return rows

    async def list_access_requests_sent(
        self, *, requester_id: UUID, team_id: UUID | None = None, status: str | None = None
    ) -> list[dict[str, Any]]:
        rows = [
            self._enrich_req(r)
            for r in self.access_requests.values()
            if r["requester_id"] == requester_id
            and (team_id is None or r["team_id"] == team_id)
            and (status is None or r["status"] == status)
        ]
        rows.sort(key=lambda x: x["created_at"], reverse=True)
        return rows

    async def decide_access_request(
        self,
        *,
        request_id: UUID,
        decision_status: str,
        expires_at: datetime | None,
        decided_at: datetime,
    ) -> dict[str, Any] | None:
        r = self.access_requests.get(request_id)
        if not r or r["status"] != "PENDING":
            return None
        r["status"] = decision_status
        r["expires_at"] = expires_at
        r["decided_at"] = decided_at
        return self._enrich_req(r)

    async def list_team_member_ids(self, team_id: UUID) -> list[UUID]:
        return [
            uid for (tid, uid) in self.memberships if tid == team_id
        ]

    def _enrich_post(
        self,
        post: dict[str, Any],
        *,
        viewer_user_id: UUID,
        active_team_id: UUID | None = None,
    ) -> dict[str, Any]:
        team = self.teams.get(post["team_id"], {})
        author = self.users.get(post["author_id"], {})
        src_doc = (
            self.documents.get(post["source_doc_id"])
            if post.get("source_doc_id")
            else None
        )
        adopted = False
        if active_team_id is not None and post.get("source_doc_id") is not None:
            src_id = post["source_doc_id"]
            adopted = any(
                d["team_id"] == active_team_id
                and (d["id"] == src_id or d.get("forked_from_doc_id") == src_id)
                for d in self.documents.values()
            )
        return {
            **post,
            "team_name": team.get("name", ""),
            "author_name": author.get("display_name", ""),
            "source_doc_title": src_doc.get("title") if src_doc else None,
            "source_doc_visibility": src_doc.get("visibility") if src_doc else None,
            "liked_by_me": (post["id"], viewer_user_id) in self.feed_likes,
            "adopted_by_active_team": adopted,
        }

    async def create_feed_post(
        self,
        *,
        team_id: UUID,
        author_id: UUID,
        source_doc_id: UUID | None,
        title: str,
        summary: str,
        tags: list[str],
        scope: str,
    ) -> dict[str, Any]:
        now = datetime.now(UTC)
        pid = uuid4()
        row = {
            "id": pid,
            "team_id": team_id,
            "author_id": author_id,
            "source_doc_id": source_doc_id,
            "title": title,
            "summary": summary,
            "tags": list(tags),
            "scope": scope,
            "like_count": 0,
            "comment_count": 0,
            "adoption_count": 0,
            "created_at": now,
            "updated_at": now,
        }
        self.feed_posts[pid] = row
        return self._enrich_post(
            row, viewer_user_id=author_id, active_team_id=team_id
        )

    async def get_feed_post_by_id(
        self, *, post_id: UUID, viewer_user_id: UUID, active_team_id: UUID | None = None
    ) -> dict[str, Any] | None:
        p = self.feed_posts.get(post_id)
        if p is None:
            return None
        return self._enrich_post(
            p, viewer_user_id=viewer_user_id, active_team_id=active_team_id
        )

    async def list_feed_posts(
        self,
        *,
        active_team_id: UUID,
        viewer_user_id: UUID,
        scope: str = "all",
        tag: str | None = None,
        search: str | None = None,
        limit: int = 20,
        offset: int = 0,
    ) -> tuple[list[dict[str, Any]], int]:
        matched: list[dict[str, Any]] = []
        search_lower = search.lower() if search else None
        for p in self.feed_posts.values():
            if scope == "cross_team" and p["scope"] != "cross_team":
                continue
            if scope == "team_only" and p["team_id"] != active_team_id:
                continue
            if scope == "all" and p["scope"] != "cross_team" and p["team_id"] != active_team_id:
                continue
            if tag is not None and tag not in (p.get("tags") or []):
                continue
            if search_lower and (
                search_lower not in p["title"].lower()
                and search_lower not in p["summary"].lower()
            ):
                continue
            matched.append(
                self._enrich_post(
                    p, viewer_user_id=viewer_user_id, active_team_id=active_team_id
                )
            )
        matched.sort(key=lambda x: x["created_at"], reverse=True)
        return matched[offset : offset + limit], len(matched)

    async def adopt_feed_post_with_outbox(
        self,
        *,
        post_id: UUID,
        source_doc: dict[str, Any],
        target_team_id: UUID,
        adopter_id: UUID,
        visibility: str,
        new_doc_id: UUID,
        idempotency_key: str,
    ) -> tuple[dict[str, Any], int, bool]:
        existing = await self.get_document_by_team_owner_sha256(
            team_id=target_team_id,
            owner_id=adopter_id,
            sha256=str(source_doc["sha256"]),
        )
        post = self.feed_posts[post_id]
        if existing is not None:
            return existing, int(post.get("adoption_count") or 0), True

        now = datetime.now(UTC)
        doc = {
            "id": new_doc_id,
            "team_id": target_team_id,
            "owner_id": adopter_id,
            "title": source_doc["title"],
            "filename": source_doc["filename"],
            "content_type": source_doc.get("content_type") or "application/pdf",
            "file_size_bytes": int(source_doc.get("file_size_bytes") or 0),
            "file_key": source_doc["file_key"],
            "sha256": source_doc["sha256"],
            "visibility": visibility,
            "discoverable": visibility == "private",
            "status": "PENDING",
            "error_message": None,
            "page_count": None,
            "chunk_count": 0,
            "forked_from_doc_id": source_doc["id"],
            "forked_from_team_id": source_doc["team_id"],
            "created_at": now,
            "updated_at": now,
        }
        self.documents[new_doc_id] = doc
        self.outbox_events.append(
            {
                "id": uuid4(),
                "aggregate_type": "document",
                "aggregate_id": new_doc_id,
                "event_type": "document.adopted",
                "payload_json": {
                    "doc_id": str(new_doc_id),
                    "team_id": str(target_team_id),
                    "owner_id": str(adopter_id),
                    "title": source_doc["title"],
                    "filename": source_doc["filename"],
                    "content_type": doc["content_type"],
                    "file_key": source_doc["file_key"],
                    "sha256": source_doc["sha256"],
                    "visibility": visibility,
                    "discoverable": visibility == "private",
                    "forked_from_doc_id": str(source_doc["id"]),
                    "forked_from_team_id": str(source_doc["team_id"]),
                },
                "idempotency_key": idempotency_key,
                "status": "PENDING",
                "processed_at": None,
                "retry_count": 0,
                "created_at": now,
            }
        )
        post["adoption_count"] = int(post.get("adoption_count") or 0) + 1
        return self._enrich_doc(doc), post["adoption_count"], False

    async def toggle_feed_like(
        self, *, post_id: UUID, user_id: UUID
    ) -> tuple[bool, int] | None:
        p = self.feed_posts.get(post_id)
        if p is None:
            return None
        key = (post_id, user_id)
        if key in self.feed_likes:
            self.feed_likes.remove(key)
            p["like_count"] = max(0, int(p.get("like_count") or 0) - 1)
            return False, p["like_count"]
        self.feed_likes.add(key)
        p["like_count"] = int(p.get("like_count") or 0) + 1
        return True, p["like_count"]

    async def list_feed_comments(self, *, post_id: UUID) -> list[dict[str, Any]]:
        out = []
        for c in self.feed_comments:
            if c["post_id"] == post_id:
                author = self.users.get(c["author_id"], {})
                out.append({**c, "author_name": author.get("display_name", "")})
        out.sort(key=lambda x: x["created_at"])
        return out

    async def create_feed_comment(
        self,
        *,
        post_id: UUID,
        author_id: UUID,
        body: str,
        parent_comment_id: UUID | None = None,
    ) -> dict[str, Any] | None:
        p = self.feed_posts.get(post_id)
        if p is None:
            return None
        if parent_comment_id is not None and not any(
            c["id"] == parent_comment_id and c["post_id"] == post_id
            for c in self.feed_comments
        ):
            return None
        row = {
            "id": uuid4(),
            "post_id": post_id,
            "author_id": author_id,
            "parent_comment_id": parent_comment_id,
            "body": body,
            "created_at": datetime.now(UTC),
        }
        self.feed_comments.append(row)
        p["comment_count"] = int(p.get("comment_count") or 0) + 1
        author = self.users.get(author_id, {})
        return {**row, "author_name": author.get("display_name", "")}

    async def list_conversations(
        self, *, team_id: UUID, user_id: UUID
    ) -> list[dict[str, Any]]:
        rows = [
            dict(c)
            for c in self.conversations.values()
            if c["team_id"] == team_id and c["user_id"] == user_id
        ]
        rows.sort(key=lambda x: x["updated_at"], reverse=True)
        return rows

    async def create_conversation(
        self, *, team_id: UUID, user_id: UUID, title: str
    ) -> dict[str, Any]:
        now = datetime.now(UTC)
        cid = uuid4()
        row = {
            "id": cid,
            "team_id": team_id,
            "user_id": user_id,
            "title": title,
            "created_at": now,
            "updated_at": now,
        }
        self.conversations[cid] = row
        return dict(row)

    async def get_conversation_by_id(
        self, conv_id: UUID
    ) -> dict[str, Any] | None:
        c = self.conversations.get(conv_id)
        return dict(c) if c else None

    async def rename_conversation(
        self, *, conv_id: UUID, title: str
    ) -> dict[str, Any] | None:
        c = self.conversations.get(conv_id)
        if c is None:
            return None
        c["title"] = title
        c["updated_at"] = datetime.now(UTC)
        return dict(c)

    async def delete_conversation(self, *, conv_id: UUID) -> None:
        self.conversations.pop(conv_id, None)
        self.conversation_messages = [
            m for m in self.conversation_messages if m["conversation_id"] != conv_id
        ]

    async def list_conversation_messages(
        self, *, conversation_id: UUID
    ) -> list[dict[str, Any]]:
        rows = [
            dict(m)
            for m in self.conversation_messages
            if m["conversation_id"] == conversation_id
        ]
        rows.sort(key=lambda x: x["created_at"])
        return rows

    async def append_conversation_message(
        self,
        *,
        conversation_id: UUID,
        role: str,
        content: str,
        citations_json: list[dict[str, Any]],
        locked_docs_json: list[dict[str, Any]],
        crag_meta_json: dict[str, Any] | None,
    ) -> dict[str, Any]:
        now = datetime.now(UTC)
        row = {
            "id": uuid4(),
            "conversation_id": conversation_id,
            "role": role,
            "content": content,
            "citations_json": list(citations_json),
            "locked_docs_json": list(locked_docs_json),
            "crag_meta_json": crag_meta_json,
            "created_at": now,
        }
        self.conversation_messages.append(row)
        if conversation_id in self.conversations:
            self.conversations[conversation_id]["updated_at"] = now
        return dict(row)


class FakeOpenFGAStore:
    """In-memory OpenFGA PDP honoring team#member, owner, public_viewer, and TTL condition."""

    def __init__(self) -> None:
        self.team_admins: dict[UUID, set[UUID]] = {}
        self.team_members: dict[UUID, set[UUID]] = {}
        self.doc_teams: dict[UUID, UUID] = {}
        self.doc_owners: dict[UUID, UUID] = {}
        self.doc_public: set[UUID] = set()
        # (doc_id, user_id) -> expires_at | None (permanent)
        self.approved_viewers: dict[tuple[UUID, UUID], datetime | None] = {}

    async def write_team_membership(
        self, *, team_id: UUID, user_id: UUID, role: str
    ) -> None:
        if role == "admin":
            self.team_admins.setdefault(team_id, set()).add(user_id)
        self.team_members.setdefault(team_id, set()).add(user_id)

    async def remove_team_membership(self, *, team_id: UUID, user_id: UUID) -> None:
        self.team_admins.get(team_id, set()).discard(user_id)
        self.team_members.get(team_id, set()).discard(user_id)

    async def write_document_initial_tuples(
        self, *, doc_id: UUID, team_id: UUID, owner_id: UUID, visibility: str
    ) -> None:
        self.doc_teams[doc_id] = team_id
        self.doc_owners[doc_id] = owner_id
        if visibility == "public":
            self.doc_public.add(doc_id)

    async def set_document_public_visibility(
        self, *, doc_id: UUID, team_id: UUID, is_public: bool
    ) -> None:
        self.doc_teams[doc_id] = team_id
        if is_public:
            self.doc_public.add(doc_id)
        else:
            self.doc_public.discard(doc_id)

    async def grant_approved_viewer(
        self, *, doc_id: UUID, user_id: UUID, expires_at: datetime | None
    ) -> None:
        self.approved_viewers[(doc_id, user_id)] = expires_at

    def _is_team_member(self, team_id: UUID | None, user_id: UUID) -> bool:
        if team_id is None:
            return False
        return (
            user_id in self.team_members.get(team_id, set())
            or user_id in self.team_admins.get(team_id, set())
        )

    async def check_document_viewer(
        self, *, user_id: UUID, doc_id: UUID, at_time: datetime | None = None
    ) -> bool:
        now = at_time or datetime.now(UTC)
        team_id = self.doc_teams.get(doc_id)
        if not self._is_team_member(team_id, user_id):
            return False
        if self.doc_owners.get(doc_id) == user_id:
            return True
        if doc_id in self.doc_public:
            return True
        if (doc_id, user_id) in self.approved_viewers:
            expiry = self.approved_viewers[(doc_id, user_id)]
            return expiry is None or now < expiry
        return False

    async def list_viewable_documents(
        self, *, user_id: UUID, at_time: datetime | None = None
    ) -> set[UUID]:
        allowed: set[UUID] = set()
        for doc_id in self.doc_owners:
            if await self.check_document_viewer(user_id=user_id, doc_id=doc_id, at_time=at_time):
                allowed.add(doc_id)
        return allowed


class FakeQdrantStore:
    """In-memory Qdrant store supporting dense+BM25 filtering and discovery probe."""

    def __init__(self) -> None:
        self.points: list[dict[str, Any]] = []

    def add_chunk(
        self,
        *,
        chunk_id: str,
        doc_id: UUID,
        team_id: UUID,
        title: str,
        page_number: int,
        section_title: str,
        visibility: str,
        discoverable: bool,
        text: str,
        dense_vector: list[float],
    ) -> None:
        self.points.append(
            {
                "chunk_id": chunk_id,
                "doc_id": str(doc_id),
                "team_id": str(team_id),
                "title": title,
                "page_number": page_number,
                "section_title": section_title,
                "visibility": visibility,
                "discoverable": discoverable,
                "text": text,
                "dense_vector": dense_vector,
            }
        )

    async def hybrid_search(
        self,
        *,
        team_id: UUID,
        allowed_doc_ids: list[UUID],
        dense_vector: list[float],
        sparse_indices: list[int],
        sparse_values: list[float],
        limit: int,
    ) -> list[dict[str, Any]]:
        allowed_strs = {str(d) for d in allowed_doc_ids}
        hits = []
        for pt in self.points:
            if pt["team_id"] != str(team_id) or pt["doc_id"] not in allowed_strs:
                continue
            score = max(0.0, _cosine(dense_vector, pt["dense_vector"]))
            hits.append({**pt, "score": score, "source": "qdrant"})
        hits.sort(key=lambda x: x["score"], reverse=True)
        return hits[:limit]

    async def discovery_probe(
        self,
        *,
        team_id: UUID,
        excluded_doc_ids: list[UUID],
        dense_vector: list[float],
        sparse_indices: list[int],
        sparse_values: list[float],
        score_threshold: float,
        limit: int = 10,
    ) -> list[UUID]:
        excluded = {str(d) for d in excluded_doc_ids}
        scored: list[tuple[float, UUID]] = []
        for pt in self.points:
            if (
                pt["team_id"] == str(team_id)
                and pt["visibility"] == "private"
                and pt["discoverable"] is True
                and pt["doc_id"] not in excluded
            ):
                score = _cosine(dense_vector, pt["dense_vector"])
                if score >= score_threshold:
                    scored.append((score, UUID(pt["doc_id"])))
        scored.sort(key=lambda x: x[0], reverse=True)
        seen: set[UUID] = set()
        out: list[UUID] = []
        for _, doc_uuid in scored[:limit]:
            if doc_uuid not in seen:
                seen.add(doc_uuid)
                out.append(doc_uuid)
        return out

    async def update_document_visibility(
        self, *, doc_id: UUID, visibility: str, discoverable: bool
    ) -> None:
        doc_str = str(doc_id)
        for pt in self.points:
            if pt["doc_id"] == doc_str:
                pt["visibility"] = visibility
                pt["discoverable"] = discoverable


class FakeNeo4jStore:
    """In-memory Neo4j edge-filtered knowledge graph store."""

    def __init__(self) -> None:
        self.edges: list[dict[str, Any]] = []

    def add_edge(
        self,
        *,
        doc_id: UUID,
        team_id: UUID,
        visibility: str,
        source_name: str,
        relation_type: str,
        target_name: str,
        evidence: str = "",
    ) -> None:
        self.edges.append(
            {
                "doc_id": str(doc_id),
                "team_id": str(team_id),
                "visibility": visibility,
                "source_name": source_name,
                "relation_type": relation_type,
                "target_name": target_name,
                "evidence": evidence,
            }
        )

    async def search_graph_facts(
        self,
        *,
        team_id: UUID,
        allowed_doc_ids: list[UUID],
        entity_terms: list[str],
        limit: int = 10,
    ) -> list[dict[str, Any]]:
        allowed_strs = {str(d) for d in allowed_doc_ids}
        terms = [t.lower() for t in entity_terms if t.strip()]
        out: list[dict[str, Any]] = []
        for idx, e in enumerate(self.edges):
            if e["team_id"] != str(team_id) or e["doc_id"] not in allowed_strs:
                continue
            blob = f"{e['source_name']} {e['relation_type']} {e['target_name']}".lower()
            if terms and not any(t in blob for t in terms):
                continue
            out.append(
                {
                    "chunk_id": f"graph-{e['doc_id']}-{idx}",
                    "doc_id": e["doc_id"],
                    "team_id": e["team_id"],
                    "title": "Knowledge Graph Fact",
                    "page_number": 1,
                    "section_title": "Knowledge Graph",
                    "text": f"{e['source_name']} -[{e['relation_type']}]-> {e['target_name']}. {e['evidence']}",
                    "score": 0.72,
                    "source": "neo4j",
                }
            )
            if len(out) >= limit:
                break
        return out

    async def update_document_visibility(self, *, doc_id: UUID, visibility: str) -> None:
        doc_str = str(doc_id)
        for e in self.edges:
            if e["doc_id"] == doc_str:
                e["visibility"] = visibility


class FakeMinIOStore:
    """In-memory S3/MinIO object store."""

    def __init__(self) -> None:
        self.objects: dict[str, tuple[bytes, str]] = {}

    async def upload_bytes(
        self, *, file_key: str, data: bytes, content_type: str
    ) -> None:
        self.objects[file_key] = (data, content_type)


class FakeRedisStore(InMemoryRateLimiterBackend):
    """In-memory Redis Pub/Sub and sliding-window rate limiter."""

    def __init__(self) -> None:
        super().__init__()
        self.published: list[tuple[UUID, str, dict[str, Any]]] = []
        self._subscribers: dict[UUID, list[asyncio.Queue[tuple[str, dict[str, Any]]]]] = {}

    async def publish_notification(
        self, *, user_id: UUID, event_type: str, data: dict[str, Any]
    ) -> None:
        self.published.append((user_id, event_type, data))
        for q in self._subscribers.get(user_id, []):
            await q.put((event_type, data))

    async def subscribe_notifications(
        self, *, user_id: UUID
    ) -> AsyncIterator[tuple[str, dict[str, Any]]]:
        q: asyncio.Queue[tuple[str, dict[str, Any]]] = asyncio.Queue()
        self._subscribers.setdefault(user_id, []).append(q)
        yield ("__subscribed__", {})
        try:
            while True:
                try:
                    item = await asyncio.wait_for(q.get(), timeout=0.05)
                    yield item
                except TimeoutError:
                    yield ("__idle__", {})
        finally:
            self._subscribers.get(user_id, []).remove(q)
