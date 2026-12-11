"""Deterministic Policy Enforcement Point (PEP) bridging Postgres & OpenFGA."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from app.core.errors import AppError, ErrorCode
from app.core.scale_guards import PermissionAndQueryCache
from app.schemas.qa import LockedDocumentOut, LockedRequestStatus
from app.stores.protocols import OpenFGAStoreProtocol, PostgresStoreProtocol

_ALLOWED_LOCKED_STATUSES: set[str] = {"NONE", "PENDING", "APPROVED", "DENIED"}


class PolicyEnforcementPoint:
    """Deterministic authorization enforcement before any chunk reaches reranker/CRAG/LLM."""

    def __init__(
        self,
        *,
        postgres: PostgresStoreProtocol,
        openfga: OpenFGAStoreProtocol,
        perm_cache: PermissionAndQueryCache | None = None,
    ) -> None:
        self._postgres = postgres
        self._openfga = openfga
        self._perm_cache = perm_cache

    async def require_team_member(self, *, team_id: UUID, user_id: UUID) -> dict[str, Any]:
        """Verify active Postgres team membership (raises 403 FORBIDDEN if removed/absent)."""
        membership = await self._postgres.get_team_membership(team_id, user_id)
        if membership is None:
            raise AppError(
                status_code=403,
                code=ErrorCode.FORBIDDEN,
                message="You are not a member of this team.",
            )
        return membership

    async def get_allowed_doc_ids(
        self, *, team_id: UUID, user_id: UUID, at_time: datetime | None = None
    ) -> list[UUID]:
        """Return READY document IDs in `team_id` authorized for `user_id` by OpenFGA."""
        await self.require_team_member(team_id=team_id, user_id=user_id)
        if at_time is None and self._perm_cache is not None:
            cached = await self._perm_cache.get_cached_allowed_docs(
                team_id=team_id, user_id=user_id
            )
            if cached is not None:
                return cached

        now = at_time or datetime.now(UTC)
        ready_team_docs = await self._postgres.get_ready_team_doc_ids(team_id)
        if not ready_team_docs:
            return []
        fga_viewable = await self._openfga.list_viewable_documents(
            user_id=user_id, at_time=now
        )
        allowed = sorted(ready_team_docs & fga_viewable, key=str)
        if at_time is None and self._perm_cache is not None:
            await self._perm_cache.set_cached_allowed_docs(
                team_id=team_id, user_id=user_id, doc_ids=allowed, ttl_seconds=15
            )
        return allowed

    async def verify_retrieved_chunks(
        self,
        *,
        team_id: UUID,
        user_id: UUID,
        allowed_doc_ids: set[UUID],
        chunks: list[dict[str, Any]],
        at_time: datetime | None = None,
    ) -> list[dict[str, Any]]:
        """Perform live OpenFGA Check on every candidate chunk's doc_id before reranking/LLM.

        Also re-verifies team membership and `doc_id in allowed_doc_ids`.
        """
        if not chunks or not allowed_doc_ids:
            return []

        await self.require_team_member(team_id=team_id, user_id=user_id)
        now = at_time or datetime.now(UTC)

        doc_check_cache: dict[UUID, bool] = {}
        verified: list[dict[str, Any]] = []
        for chunk in chunks:
            raw_doc_id = chunk.get("doc_id")
            chunk_team_id = str(chunk.get("team_id") or "")
            if chunk_team_id and chunk_team_id != str(team_id):
                continue
            try:
                doc_uuid = UUID(str(raw_doc_id))
            except (ValueError, TypeError):
                continue
            if doc_uuid not in allowed_doc_ids:
                continue
            if doc_uuid not in doc_check_cache:
                doc_check_cache[doc_uuid] = await self._openfga.check_document_viewer(
                    user_id=user_id, doc_id=doc_uuid, at_time=now
                )
            if doc_check_cache[doc_uuid]:
                verified.append(chunk)
        return verified

    async def resolve_locked_documents_metadata(
        self,
        *,
        team_id: UUID,
        user_id: UUID,
        discovered_doc_ids: list[UUID],
        allowed_doc_ids: set[UUID],
    ) -> list[LockedDocumentOut]:
        """Fetch ONLY safe Postgres metadata for locked discoverable private documents.

        Never touches Qdrant text/scores. Maps EXPIRED/REVOKED statuses to NONE.
        """
        filtered_ids = [d for d in discovered_doc_ids if d not in allowed_doc_ids]
        if not filtered_ids:
            return []
        rows = await self._postgres.get_discoverable_docs_metadata(
            team_id=team_id, doc_ids=filtered_ids, requester_id=user_id
        )
        locked: list[LockedDocumentOut] = []
        for row in rows:
            raw_status = str(row.get("request_status") or "NONE").upper()
            req_status: LockedRequestStatus = (
                raw_status if raw_status in _ALLOWED_LOCKED_STATUSES else "NONE"  # type: ignore[assignment]
            )
            locked.append(
                LockedDocumentOut(
                    doc_id=str(row["doc_id"]),
                    title=str(row["title"]),
                    owner_id=str(row["owner_id"]),
                    owner_name=str(row["owner_name"]),
                    request_status=req_status,
                )
            )
        return locked

    async def get_document_or_404(
        self, *, doc_id: UUID, user_id: UUID, require_owner: bool = False
    ) -> dict[str, Any]:
        """Load a document honoring non-discoverable 404 existence-hiding rules.

        Security invariant #3:
        - Unauthorized callers on `visibility='private' AND discoverable=false` ALWAYS receive 404.
        - Non-members of the document's team receive 404 if non-discoverable private, else 403.
        - Non-owners when `require_owner=True` receive 404 if non-discoverable private, else 403.
        """
        doc = await self._postgres.get_document_by_id(doc_id)
        if doc is None:
            raise AppError(
                status_code=404,
                code=ErrorCode.NOT_FOUND,
                message="Document not found.",
            )

        is_owner = doc["owner_id"] == user_id
        is_hidden_private = doc["visibility"] == "private" and not doc["discoverable"]
        membership = await self._postgres.get_team_membership(doc["team_id"], user_id)

        if membership is None:
            if is_hidden_private:
                raise AppError(
                    status_code=404,
                    code=ErrorCode.NOT_FOUND,
                    message="Document not found.",
                )
            raise AppError(
                status_code=403,
                code=ErrorCode.FORBIDDEN,
                message="You are not a member of this document's team.",
            )

        if require_owner and not is_owner:
            if is_hidden_private:
                # Even if an approved viewer is in the team, check viewer before deciding 403 vs 404
                is_viewer = await self._openfga.check_document_viewer(
                    user_id=user_id, doc_id=doc_id, at_time=datetime.now(UTC)
                )
                if not is_viewer:
                    raise AppError(
                        status_code=404,
                        code=ErrorCode.NOT_FOUND,
                        message="Document not found.",
                    )
            raise AppError(
                status_code=403,
                code=ErrorCode.FORBIDDEN,
                message="Only the document owner may modify visibility.",
            )

        if is_hidden_private and not is_owner:
            is_viewer = await self._openfga.check_document_viewer(
                user_id=user_id, doc_id=doc_id, at_time=datetime.now(UTC)
            )
            if not is_viewer:
                raise AppError(
                    status_code=404,
                    code=ErrorCode.NOT_FOUND,
                    message="Document not found.",
                )

        return doc
