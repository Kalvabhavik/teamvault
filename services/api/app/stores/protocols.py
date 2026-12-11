"""Protocol interfaces for all storage and external service adapters."""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import datetime
from typing import Any, Protocol
from uuid import UUID


class PostgresStoreProtocol(Protocol):
    async def get_user_by_email(self, email: str) -> dict[str, Any] | None: ...
    async def get_user_by_id(self, user_id: UUID) -> dict[str, Any] | None: ...
    async def create_user(
        self, *, email: str, password_hash: str, display_name: str
    ) -> dict[str, Any]: ...
    async def list_user_teams(self, user_id: UUID) -> list[dict[str, Any]]: ...
    async def create_team(
        self, *, name: str, slug: str, creator_id: UUID
    ) -> dict[str, Any]: ...
    async def get_team_by_id(self, team_id: UUID) -> dict[str, Any] | None: ...
    async def get_team_membership(
        self, team_id: UUID, user_id: UUID
    ) -> dict[str, Any] | None: ...
    async def add_team_member(
        self, *, team_id: UUID, user_id: UUID, role: str
    ) -> dict[str, Any]: ...
    async def get_document_by_id(self, doc_id: UUID) -> dict[str, Any] | None: ...
    async def get_document_by_team_owner_sha256(
        self, *, team_id: UUID, owner_id: UUID, sha256: str
    ) -> dict[str, Any] | None: ...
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
    ) -> dict[str, Any]: ...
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
    ) -> tuple[list[dict[str, Any]], int]: ...
    async def update_document_visibility(
        self, *, doc_id: UUID, visibility: str, discoverable: bool
    ) -> dict[str, Any] | None: ...
    async def get_ready_team_doc_ids(self, team_id: UUID) -> set[UUID]: ...
    async def get_discoverable_docs_metadata(
        self, *, team_id: UUID, doc_ids: list[UUID], requester_id: UUID
    ) -> list[dict[str, Any]]: ...
    async def create_access_request(
        self,
        *,
        doc_id: UUID,
        team_id: UUID,
        requester_id: UUID,
        owner_id: UUID,
        reason: str | None,
    ) -> tuple[dict[str, Any], bool]: ...
    async def get_access_request_by_id(self, request_id: UUID) -> dict[str, Any] | None: ...
    async def list_access_requests_inbox(
        self, *, owner_id: UUID, team_id: UUID | None = None, status: str | None = None
    ) -> list[dict[str, Any]]: ...
    async def list_access_requests_sent(
        self, *, requester_id: UUID, team_id: UUID | None = None, status: str | None = None
    ) -> list[dict[str, Any]]: ...
    async def decide_access_request(
        self,
        *,
        request_id: UUID,
        decision_status: str,
        expires_at: datetime | None,
        decided_at: datetime,
    ) -> dict[str, Any] | None: ...
    async def list_team_member_ids(self, team_id: UUID) -> list[UUID]: ...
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
    ) -> dict[str, Any]: ...
    async def get_feed_post_by_id(
        self, *, post_id: UUID, viewer_user_id: UUID, active_team_id: UUID | None = None
    ) -> dict[str, Any] | None: ...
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
    ) -> tuple[list[dict[str, Any]], int]: ...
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
    ) -> tuple[dict[str, Any], int, bool]: ...
    async def toggle_feed_like(
        self, *, post_id: UUID, user_id: UUID
    ) -> tuple[bool, int] | None: ...
    async def list_feed_comments(self, *, post_id: UUID) -> list[dict[str, Any]]: ...
    async def create_feed_comment(
        self,
        *,
        post_id: UUID,
        author_id: UUID,
        body: str,
        parent_comment_id: UUID | None = None,
    ) -> dict[str, Any] | None: ...
    async def list_conversations(
        self, *, team_id: UUID, user_id: UUID
    ) -> list[dict[str, Any]]: ...
    async def create_conversation(
        self, *, team_id: UUID, user_id: UUID, title: str
    ) -> dict[str, Any]: ...
    async def get_conversation_by_id(
        self, conv_id: UUID
    ) -> dict[str, Any] | None: ...
    async def rename_conversation(
        self, *, conv_id: UUID, title: str
    ) -> dict[str, Any] | None: ...
    async def delete_conversation(self, *, conv_id: UUID) -> None: ...
    async def list_conversation_messages(
        self, *, conversation_id: UUID
    ) -> list[dict[str, Any]]: ...
    async def append_conversation_message(
        self,
        *,
        conversation_id: UUID,
        role: str,
        content: str,
        citations_json: list[dict[str, Any]],
        locked_docs_json: list[dict[str, Any]],
        crag_meta_json: dict[str, Any] | None,
    ) -> dict[str, Any]: ...


class OpenFGAStoreProtocol(Protocol):
    async def write_team_membership(
        self, *, team_id: UUID, user_id: UUID, role: str
    ) -> None: ...
    async def write_document_initial_tuples(
        self, *, doc_id: UUID, team_id: UUID, owner_id: UUID, visibility: str
    ) -> None: ...
    async def set_document_public_visibility(
        self, *, doc_id: UUID, team_id: UUID, is_public: bool
    ) -> None: ...
    async def grant_approved_viewer(
        self, *, doc_id: UUID, user_id: UUID, expires_at: datetime | None
    ) -> None: ...
    async def list_viewable_documents(
        self, *, user_id: UUID, at_time: datetime | None = None
    ) -> set[UUID]: ...
    async def check_document_viewer(
        self, *, user_id: UUID, doc_id: UUID, at_time: datetime | None = None
    ) -> bool: ...


class QdrantStoreProtocol(Protocol):
    async def hybrid_search(
        self,
        *,
        team_id: UUID,
        allowed_doc_ids: list[UUID],
        dense_vector: list[float],
        sparse_indices: list[int],
        sparse_values: list[float],
        limit: int,
    ) -> list[dict[str, Any]]: ...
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
    ) -> list[UUID]: ...
    async def update_document_visibility(
        self, *, doc_id: UUID, visibility: str, discoverable: bool
    ) -> None: ...


class Neo4jStoreProtocol(Protocol):
    async def search_graph_facts(
        self,
        *,
        team_id: UUID,
        allowed_doc_ids: list[UUID],
        entity_terms: list[str],
        limit: int = 10,
    ) -> list[dict[str, Any]]: ...
    async def update_document_visibility(self, *, doc_id: UUID, visibility: str) -> None: ...


class MinIOStoreProtocol(Protocol):
    async def upload_bytes(
        self, *, file_key: str, data: bytes, content_type: str
    ) -> None: ...


class RedisStoreProtocol(Protocol):
    async def publish_notification(
        self, *, user_id: UUID, event_type: str, data: dict[str, Any]
    ) -> None: ...
    def subscribe_notifications(
        self, *, user_id: UUID
    ) -> AsyncIterator[tuple[str, dict[str, Any]]]: ...
    async def check_rate_limit(
        self, *, key: str, limit: int, window_seconds: int
    ) -> tuple[bool, int, int]: ...
