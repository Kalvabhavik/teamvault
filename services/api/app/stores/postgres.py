"""PostgreSQL repository implementation using psycopg3 AsyncConnectionPool."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from psycopg import errors as pg_errors
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from app.core.errors import AppError, ErrorCode


class PostgresStore:
    """Async PostgreSQL data access layer for users, teams, documents, outbox, and requests."""

    def __init__(self, database_url: str) -> None:
        self._database_url = database_url
        self._pool: AsyncConnectionPool | None = None

    async def open(self) -> None:
        if self._pool is None:
            self._pool = AsyncConnectionPool(
                conninfo=self._database_url,
                min_size=10,
                max_size=50,
                open=False,
                kwargs={"row_factory": dict_row},
            )
            await self._pool.open()

    async def close(self) -> None:
        if self._pool is not None:
            await self._pool.close()
            self._pool = None

    def _get_pool(self) -> AsyncConnectionPool:
        if self._pool is None:
            raise RuntimeError("PostgresStore pool is not opened.")
        return self._pool

    async def get_user_by_email(self, email: str) -> dict[str, Any] | None:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                """
                SELECT id, email, password_hash, display_name, created_at, updated_at
                FROM users
                WHERE lower(email) = lower(%s)
                """,
                (email,),
            )
            return await cur.fetchone()

    async def get_user_by_id(self, user_id: UUID) -> dict[str, Any] | None:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                """
                SELECT id, email, password_hash, display_name, created_at, updated_at
                FROM users
                WHERE id = %s
                """,
                (user_id,),
            )
            return await cur.fetchone()

    async def create_user(
        self, *, email: str, password_hash: str, display_name: str
    ) -> dict[str, Any]:
        async with self._get_pool().connection() as conn:
            try:
                cur = await conn.execute(
                    """
                    INSERT INTO users (email, password_hash, display_name)
                    VALUES (%s, %s, %s)
                    RETURNING id, email, password_hash, display_name, created_at, updated_at
                    """,
                    (email.lower(), password_hash, display_name.strip()),
                )
                row = await cur.fetchone()
                await conn.commit()
                assert row is not None
                return row
            except pg_errors.UniqueViolation as exc:
                await conn.rollback()
                raise AppError(
                    status_code=409,
                    code=ErrorCode.CONFLICT,
                    message="An account with this email already exists.",
                ) from exc

    async def list_user_teams(self, user_id: UUID) -> list[dict[str, Any]]:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                """
                SELECT t.id, t.name, t.slug, tm.role, t.created_at
                FROM teams t
                JOIN team_memberships tm ON tm.team_id = t.id
                WHERE tm.user_id = %s
                ORDER BY t.created_at ASC
                """,
                (user_id,),
            )
            return list(await cur.fetchall())

    async def create_team(
        self, *, name: str, slug: str, creator_id: UUID
    ) -> dict[str, Any]:
        async with self._get_pool().connection() as conn:
            try:
                cur = await conn.execute(
                    """
                    INSERT INTO teams (name, slug, created_by)
                    VALUES (%s, %s, %s)
                    RETURNING id, name, slug, created_at
                    """,
                    (name.strip(), slug, creator_id),
                )
                team = await cur.fetchone()
                assert team is not None
                await conn.execute(
                    """
                    INSERT INTO team_memberships (team_id, user_id, role)
                    VALUES (%s, %s, 'admin')
                    """,
                    (team["id"], creator_id),
                )
                await conn.commit()
                return {**team, "role": "admin"}
            except pg_errors.UniqueViolation as exc:
                await conn.rollback()
                raise AppError(
                    status_code=409,
                    code=ErrorCode.CONFLICT,
                    message="A team with this slug already exists.",
                ) from exc

    async def get_team_by_id(self, team_id: UUID) -> dict[str, Any] | None:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                "SELECT id, name, slug, created_by, created_at FROM teams WHERE id = %s",
                (team_id,),
            )
            return await cur.fetchone()

    async def get_team_membership(
        self, team_id: UUID, user_id: UUID
    ) -> dict[str, Any] | None:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                """
                SELECT team_id, user_id, role, created_at
                FROM team_memberships
                WHERE team_id = %s AND user_id = %s
                """,
                (team_id, user_id),
            )
            return await cur.fetchone()

    async def add_team_member(
        self, *, team_id: UUID, user_id: UUID, role: str
    ) -> dict[str, Any]:
        async with self._get_pool().connection() as conn:
            try:
                await conn.execute(
                    """
                    INSERT INTO team_memberships (team_id, user_id, role)
                    VALUES (%s, %s, %s)
                    """,
                    (team_id, user_id, role),
                )
                cur = await conn.execute(
                    """
                    SELECT tm.team_id, tm.user_id, u.email, u.display_name, tm.role
                    FROM team_memberships tm
                    JOIN users u ON u.id = tm.user_id
                    WHERE tm.team_id = %s AND tm.user_id = %s
                    """,
                    (team_id, user_id),
                )
                row = await cur.fetchone()
                await conn.commit()
                assert row is not None
                return row
            except pg_errors.UniqueViolation as exc:
                await conn.rollback()
                raise AppError(
                    status_code=409,
                    code=ErrorCode.CONFLICT,
                    message="User is already a member of this team.",
                ) from exc

    async def get_document_by_id(self, doc_id: UUID) -> dict[str, Any] | None:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                """
                SELECT d.*, u.display_name AS owner_name
                FROM documents d
                JOIN users u ON u.id = d.owner_id
                WHERE d.id = %s
                """,
                (doc_id,),
            )
            return await cur.fetchone()

    async def get_document_by_team_owner_sha256(
        self, *, team_id: UUID, owner_id: UUID, sha256: str
    ) -> dict[str, Any] | None:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                """
                SELECT d.*, u.display_name AS owner_name
                FROM documents d
                JOIN users u ON u.id = d.owner_id
                WHERE d.team_id = %s AND d.owner_id = %s AND d.sha256 = %s
                """,
                (team_id, owner_id, sha256),
            )
            return await cur.fetchone()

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
        payload = {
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
        }
        async with self._get_pool().connection() as conn:
            try:
                cur = await conn.execute(
                    """
                    INSERT INTO documents (
                        id, team_id, owner_id, title, filename, content_type,
                        file_size_bytes, file_key, sha256, visibility, discoverable, status
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'PENDING')
                    RETURNING *
                    """,
                    (
                        doc_id,
                        team_id,
                        owner_id,
                        title,
                        filename,
                        content_type,
                        file_size_bytes,
                        file_key,
                        sha256,
                        visibility,
                        discoverable,
                    ),
                )
                doc = await cur.fetchone()
                assert doc is not None
                await conn.execute(
                    """
                    INSERT INTO outbox_events (
                        aggregate_type, aggregate_id, event_type, payload_json, idempotency_key
                    )
                    VALUES ('document', %s, 'document.uploaded', %s::jsonb, %s)
                    """,
                    (doc_id, json.dumps(payload), idempotency_key),
                )
                owner_cur = await conn.execute(
                    "SELECT display_name FROM users WHERE id = %s",
                    (owner_id,),
                )
                owner_row = await owner_cur.fetchone()
                await conn.commit()
                doc["owner_name"] = owner_row["display_name"] if owner_row else ""
                return doc
            except pg_errors.UniqueViolation as exc:
                await conn.rollback()
                raise AppError(
                    status_code=409,
                    code=ErrorCode.CONFLICT,
                    message="Duplicate document upload detected.",
                ) from exc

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
        approved_list = list(approved_doc_ids)
        filters = ["d.team_id = %s"]
        params: list[Any] = [team_id]

        # Security rule: public OR owned OR OpenFGA approved_viewer OR (private AND discoverable=true)
        if approved_list:
            filters.append(
                "(d.visibility = 'public' OR d.owner_id = %s OR d.id = ANY(%s) "
                "OR (d.visibility = 'private' AND d.discoverable = TRUE))"
            )
            params.extend([user_id, approved_list])
        else:
            filters.append(
                "(d.visibility = 'public' OR d.owner_id = %s "
                "OR (d.visibility = 'private' AND d.discoverable = TRUE))"
            )
            params.append(user_id)

        if visibility is not None:
            filters.append("d.visibility = %s")
            params.append(visibility)
        if status is not None:
            filters.append("d.status = %s")
            params.append(status)

        where_sql = " AND ".join(filters)
        async with self._get_pool().connection() as conn:
            count_cur = await conn.execute(
                f"SELECT COUNT(*) AS total FROM documents d WHERE {where_sql}",
                tuple(params),
            )
            count_row = await count_cur.fetchone()
            total = int(count_row["total"]) if count_row else 0

            data_cur = await conn.execute(
                f"""
                SELECT d.*, u.display_name AS owner_name
                FROM documents d
                JOIN users u ON u.id = d.owner_id
                WHERE {where_sql}
                ORDER BY d.created_at DESC
                LIMIT %s OFFSET %s
                """,
                (*params, limit, offset),
            )
            rows = list(await data_cur.fetchall())
            return rows, total

    async def update_document_visibility(
        self, *, doc_id: UUID, visibility: str, discoverable: bool
    ) -> dict[str, Any] | None:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                """
                UPDATE documents
                SET visibility = %s, discoverable = %s, updated_at = NOW()
                WHERE id = %s
                RETURNING *
                """,
                (visibility, discoverable, doc_id),
            )
            doc = await cur.fetchone()
            if doc is None:
                await conn.rollback()
                return None
            owner_cur = await conn.execute(
                "SELECT display_name FROM users WHERE id = %s", (doc["owner_id"],)
            )
            owner_row = await owner_cur.fetchone()
            await conn.commit()
            doc["owner_name"] = owner_row["display_name"] if owner_row else ""
            return doc

    async def get_ready_team_doc_ids(self, team_id: UUID) -> set[UUID]:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                "SELECT id FROM documents WHERE team_id = %s AND status = 'READY'",
                (team_id,),
            )
            return {row["id"] for row in await cur.fetchall()}

    async def get_discoverable_docs_metadata(
        self, *, team_id: UUID, doc_ids: list[UUID], requester_id: UUID
    ) -> list[dict[str, Any]]:
        if not doc_ids:
            return []
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                """
                SELECT
                    d.id AS doc_id,
                    d.title,
                    d.owner_id,
                    u.display_name AS owner_name,
                    COALESCE(
                        (
                            SELECT CASE
                                WHEN ar.status IN ('EXPIRED', 'REVOKED') THEN 'NONE'
                                WHEN ar.status = 'APPROVED'
                                     AND ar.expires_at IS NOT NULL
                                     AND ar.expires_at <= NOW() THEN 'NONE'
                                ELSE ar.status
                            END
                            FROM access_requests ar
                            WHERE ar.doc_id = d.id AND ar.requester_id = %s
                            ORDER BY ar.created_at DESC
                            LIMIT 1
                        ),
                        'NONE'
                    ) AS request_status
                FROM documents d
                JOIN users u ON u.id = d.owner_id
                WHERE d.team_id = %s
                  AND d.id = ANY(%s)
                  AND d.visibility = 'private'
                  AND d.discoverable = TRUE
                  AND d.owner_id <> %s
                """,
                (requester_id, team_id, doc_ids, requester_id),
            )
            return list(await cur.fetchall())

    async def create_access_request(
        self,
        *,
        doc_id: UUID,
        team_id: UUID,
        requester_id: UUID,
        owner_id: UUID,
        reason: str | None,
    ) -> tuple[dict[str, Any], bool]:
        async with self._get_pool().connection() as conn:
            existing_cur = await conn.execute(
                """
                SELECT ar.*, d.title AS doc_title,
                       req.display_name AS requester_name,
                       own.display_name AS owner_name
                FROM access_requests ar
                JOIN documents d ON d.id = ar.doc_id
                JOIN users req ON req.id = ar.requester_id
                JOIN users own ON own.id = ar.owner_id
                WHERE ar.doc_id = %s AND ar.requester_id = %s AND ar.status = 'PENDING'
                LIMIT 1
                """,
                (doc_id, requester_id),
            )
            existing = await existing_cur.fetchone()
            if existing is not None:
                return existing, False

            try:
                ins_cur = await conn.execute(
                    """
                    INSERT INTO access_requests (doc_id, team_id, requester_id, owner_id, reason, status)
                    VALUES (%s, %s, %s, %s, %s, 'PENDING')
                    RETURNING id
                    """,
                    (doc_id, team_id, requester_id, owner_id, reason),
                )
                created_id = (await ins_cur.fetchone())["id"]  # type: ignore[index]
                await conn.commit()
            except pg_errors.UniqueViolation:
                await conn.rollback()
                retry_cur = await conn.execute(
                    """
                    SELECT ar.*, d.title AS doc_title,
                           req.display_name AS requester_name,
                           own.display_name AS owner_name
                    FROM access_requests ar
                    JOIN documents d ON d.id = ar.doc_id
                    JOIN users req ON req.id = ar.requester_id
                    JOIN users own ON own.id = ar.owner_id
                    WHERE ar.doc_id = %s AND ar.requester_id = %s AND ar.status = 'PENDING'
                    LIMIT 1
                    """,
                    (doc_id, requester_id),
                )
                row = await retry_cur.fetchone()
                assert row is not None
                return row, False

            row = await self.get_access_request_by_id(created_id)
            assert row is not None
            return row, True

    async def get_access_request_by_id(self, request_id: UUID) -> dict[str, Any] | None:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                """
                SELECT ar.*, d.title AS doc_title,
                       req.display_name AS requester_name,
                       own.display_name AS owner_name
                FROM access_requests ar
                JOIN documents d ON d.id = ar.doc_id
                JOIN users req ON req.id = ar.requester_id
                JOIN users own ON own.id = ar.owner_id
                WHERE ar.id = %s
                """,
                (request_id,),
            )
            return await cur.fetchone()

    async def list_access_requests_inbox(
        self, *, owner_id: UUID, team_id: UUID | None = None, status: str | None = None
    ) -> list[dict[str, Any]]:
        filters = ["ar.owner_id = %s"]
        params: list[Any] = [owner_id]
        if team_id is not None:
            filters.append("ar.team_id = %s")
            params.append(team_id)
        if status is not None:
            filters.append("ar.status = %s")
            params.append(status)
        where_sql = " AND ".join(filters)
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                f"""
                SELECT ar.*, d.title AS doc_title,
                       req.display_name AS requester_name,
                       own.display_name AS owner_name
                FROM access_requests ar
                JOIN documents d ON d.id = ar.doc_id
                JOIN users req ON req.id = ar.requester_id
                JOIN users own ON own.id = ar.owner_id
                WHERE {where_sql}
                ORDER BY ar.created_at DESC
                """,
                tuple(params),
            )
            return list(await cur.fetchall())

    async def list_access_requests_sent(
        self, *, requester_id: UUID, team_id: UUID | None = None, status: str | None = None
    ) -> list[dict[str, Any]]:
        filters = ["ar.requester_id = %s"]
        params: list[Any] = [requester_id]
        if team_id is not None:
            filters.append("ar.team_id = %s")
            params.append(team_id)
        if status is not None:
            filters.append("ar.status = %s")
            params.append(status)
        where_sql = " AND ".join(filters)
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                f"""
                SELECT ar.*, d.title AS doc_title,
                       req.display_name AS requester_name,
                       own.display_name AS owner_name
                FROM access_requests ar
                JOIN documents d ON d.id = ar.doc_id
                JOIN users req ON req.id = ar.requester_id
                JOIN users own ON own.id = ar.owner_id
                WHERE {where_sql}
                ORDER BY ar.created_at DESC
                """,
                tuple(params),
            )
            return list(await cur.fetchall())

    async def decide_access_request(
        self,
        *,
        request_id: UUID,
        decision_status: str,
        expires_at: datetime | None,
        decided_at: datetime,
    ) -> dict[str, Any] | None:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                """
                UPDATE access_requests
                SET status = %s, expires_at = %s, decided_at = %s
                WHERE id = %s AND status = 'PENDING'
                RETURNING id
                """,
                (decision_status, expires_at, decided_at.astimezone(UTC), request_id),
            )
            updated = await cur.fetchone()
            if updated is None:
                await conn.rollback()
                return None
            await conn.commit()
        return await self.get_access_request_by_id(request_id)

    async def list_team_member_ids(self, team_id: UUID) -> list[UUID]:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                "SELECT user_id FROM team_memberships WHERE team_id = %s",
                (team_id,),
            )
            return [row["user_id"] for row in await cur.fetchall()]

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
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                """
                INSERT INTO feed_posts (
                    team_id, author_id, source_doc_id, title, summary, tags, scope
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s)
                RETURNING id
                """,
                (team_id, author_id, source_doc_id, title, summary, tags, scope),
            )
            row = await cur.fetchone()
            assert row is not None
            await conn.commit()
            created_id = row["id"]
        fetched = await self.get_feed_post_by_id(
            post_id=created_id, viewer_user_id=author_id, active_team_id=team_id
        )
        assert fetched is not None
        return fetched

    async def get_feed_post_by_id(
        self, *, post_id: UUID, viewer_user_id: UUID, active_team_id: UUID | None = None
    ) -> dict[str, Any] | None:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                """
                SELECT
                    fp.*,
                    t.name AS team_name,
                    u.display_name AS author_name,
                    d.title AS source_doc_title,
                    d.visibility AS source_doc_visibility,
                    EXISTS (
                        SELECT 1 FROM feed_likes fl
                        WHERE fl.post_id = fp.id AND fl.user_id = %s
                    ) AS liked_by_me,
                    CASE
                        WHEN %s::uuid IS NULL OR fp.source_doc_id IS NULL THEN FALSE
                        ELSE EXISTS (
                            SELECT 1 FROM documents d2
                            WHERE d2.team_id = %s::uuid
                              AND (d2.id = fp.source_doc_id OR d2.forked_from_doc_id = fp.source_doc_id)
                        )
                    END AS adopted_by_active_team
                FROM feed_posts fp
                JOIN teams t ON t.id = fp.team_id
                JOIN users u ON u.id = fp.author_id
                LEFT JOIN documents d ON d.id = fp.source_doc_id
                WHERE fp.id = %s
                """,
                (viewer_user_id, active_team_id, active_team_id, post_id),
            )
            return await cur.fetchone()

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
        filters: list[str] = []
        params: list[Any] = []
        if scope == "cross_team":
            filters.append("fp.scope = 'cross_team'")
        elif scope == "team_only":
            filters.append("fp.team_id = %s")
            params.append(active_team_id)
        else:
            filters.append("(fp.scope = 'cross_team' OR fp.team_id = %s)")
            params.append(active_team_id)

        if tag is not None:
            filters.append("%s = ANY(fp.tags)")
            params.append(tag)
        if search is not None:
            filters.append("(fp.title ILIKE %s OR fp.summary ILIKE %s)")
            like_q = f"%{search}%"
            params.extend([like_q, like_q])

        where_sql = " AND ".join(filters)
        async with self._get_pool().connection() as conn:
            count_cur = await conn.execute(
                f"SELECT COUNT(*) AS total FROM feed_posts fp WHERE {where_sql}",
                tuple(params),
            )
            count_row = await count_cur.fetchone()
            total = int(count_row["total"]) if count_row else 0

            cur = await conn.execute(
                f"""
                SELECT
                    fp.*,
                    t.name AS team_name,
                    u.display_name AS author_name,
                    d.title AS source_doc_title,
                    d.visibility AS source_doc_visibility,
                    EXISTS (
                        SELECT 1 FROM feed_likes fl
                        WHERE fl.post_id = fp.id AND fl.user_id = %s
                    ) AS liked_by_me,
                    CASE
                        WHEN fp.source_doc_id IS NULL THEN FALSE
                        ELSE EXISTS (
                            SELECT 1 FROM documents d2
                            WHERE d2.team_id = %s
                              AND (d2.id = fp.source_doc_id OR d2.forked_from_doc_id = fp.source_doc_id)
                        )
                    END AS adopted_by_active_team
                FROM feed_posts fp
                JOIN teams t ON t.id = fp.team_id
                JOIN users u ON u.id = fp.author_id
                LEFT JOIN documents d ON d.id = fp.source_doc_id
                WHERE {where_sql}
                ORDER BY fp.created_at DESC
                LIMIT %s OFFSET %s
                """,
                (viewer_user_id, active_team_id, *params, limit, offset),
            )
            rows = list(await cur.fetchall())
            return rows, total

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
        async with self._get_pool().connection() as conn:
            if existing is not None:
                cnt_cur = await conn.execute(
                    "SELECT adoption_count FROM feed_posts WHERE id = %s",
                    (post_id,),
                )
                cnt_row = await cnt_cur.fetchone()
                count = int(cnt_row["adoption_count"]) if cnt_row else 0
                return existing, count, True

            payload = {
                "doc_id": str(new_doc_id),
                "team_id": str(target_team_id),
                "owner_id": str(adopter_id),
                "title": source_doc["title"],
                "filename": source_doc["filename"],
                "content_type": source_doc.get("content_type") or "application/pdf",
                "file_key": source_doc["file_key"],
                "sha256": source_doc["sha256"],
                "visibility": visibility,
                "discoverable": visibility == "private",
                "forked_from_doc_id": str(source_doc["id"]),
                "forked_from_team_id": str(source_doc["team_id"]),
            }
            cur = await conn.execute(
                """
                INSERT INTO documents (
                    id, team_id, owner_id, title, filename, content_type,
                    file_size_bytes, file_key, sha256, visibility, discoverable,
                    status, forked_from_doc_id, forked_from_team_id
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'PENDING', %s, %s)
                RETURNING *
                """,
                (
                    new_doc_id,
                    target_team_id,
                    adopter_id,
                    source_doc["title"],
                    source_doc["filename"],
                    source_doc.get("content_type") or "application/pdf",
                    int(source_doc.get("file_size_bytes") or 0),
                    source_doc["file_key"],
                    source_doc["sha256"],
                    visibility,
                    visibility == "private",
                    source_doc["id"],
                    source_doc["team_id"],
                ),
            )
            doc = await cur.fetchone()
            assert doc is not None
            await conn.execute(
                """
                INSERT INTO outbox_events (
                    aggregate_type, aggregate_id, event_type, payload_json, idempotency_key
                )
                VALUES ('document', %s, 'document.adopted', %s::jsonb, %s)
                """,
                (new_doc_id, json.dumps(payload), idempotency_key),
            )
            await conn.execute(
                "UPDATE documents SET adoption_count = adoption_count + 1 WHERE id = %s",
                (source_doc["id"],),
            )
            post_cur = await conn.execute(
                """
                UPDATE feed_posts
                SET adoption_count = adoption_count + 1
                WHERE id = %s
                RETURNING adoption_count
                """,
                (post_id,),
            )
            post_row = await post_cur.fetchone()
            owner_cur = await conn.execute(
                "SELECT display_name FROM users WHERE id = %s", (adopter_id,)
            )
            owner_row = await owner_cur.fetchone()
            await conn.commit()
            doc["owner_name"] = owner_row["display_name"] if owner_row else ""
            return doc, int(post_row["adoption_count"]) if post_row else 1, False

    async def toggle_feed_like(
        self, *, post_id: UUID, user_id: UUID
    ) -> tuple[bool, int] | None:
        async with self._get_pool().connection() as conn:
            exists_cur = await conn.execute(
                "SELECT 1 FROM feed_posts WHERE id = %s", (post_id,)
            )
            if await exists_cur.fetchone() is None:
                return None
            del_cur = await conn.execute(
                "DELETE FROM feed_likes WHERE post_id = %s AND user_id = %s RETURNING post_id",
                (post_id, user_id),
            )
            removed = await del_cur.fetchone()
            if removed is not None:
                upd = await conn.execute(
                    """
                    UPDATE feed_posts
                    SET like_count = GREATEST(0, like_count - 1)
                    WHERE id = %s
                    RETURNING like_count
                    """,
                    (post_id,),
                )
                row = await upd.fetchone()
                await conn.commit()
                return False, int(row["like_count"]) if row else 0
            await conn.execute(
                "INSERT INTO feed_likes (post_id, user_id) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                (post_id, user_id),
            )
            upd = await conn.execute(
                """
                UPDATE feed_posts
                SET like_count = like_count + 1
                WHERE id = %s
                RETURNING like_count
                """,
                (post_id,),
            )
            row = await upd.fetchone()
            await conn.commit()
            return True, int(row["like_count"]) if row else 1

    async def list_feed_comments(self, *, post_id: UUID) -> list[dict[str, Any]]:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                """
                SELECT fc.*, u.display_name AS author_name
                FROM feed_comments fc
                JOIN users u ON u.id = fc.author_id
                WHERE fc.post_id = %s
                ORDER BY fc.created_at ASC
                """,
                (post_id,),
            )
            return list(await cur.fetchall())

    async def create_feed_comment(
        self,
        *,
        post_id: UUID,
        author_id: UUID,
        body: str,
        parent_comment_id: UUID | None = None,
    ) -> dict[str, Any] | None:
        async with self._get_pool().connection() as conn:
            post_cur = await conn.execute(
                "SELECT 1 FROM feed_posts WHERE id = %s", (post_id,)
            )
            if await post_cur.fetchone() is None:
                return None
            if parent_comment_id is not None:
                par_cur = await conn.execute(
                    "SELECT 1 FROM feed_comments WHERE id = %s AND post_id = %s",
                    (parent_comment_id, post_id),
                )
                if await par_cur.fetchone() is None:
                    return None
            cur = await conn.execute(
                """
                INSERT INTO feed_comments (post_id, author_id, parent_comment_id, body)
                VALUES (%s, %s, %s, %s)
                RETURNING *
                """,
                (post_id, author_id, parent_comment_id, body),
            )
            row = await cur.fetchone()
            assert row is not None
            await conn.execute(
                "UPDATE feed_posts SET comment_count = comment_count + 1 WHERE id = %s",
                (post_id,),
            )
            author_cur = await conn.execute(
                "SELECT display_name FROM users WHERE id = %s", (author_id,)
            )
            author_row = await author_cur.fetchone()
            await conn.commit()
            row["author_name"] = author_row["display_name"] if author_row else ""
            return row

    async def list_conversations(
        self, *, team_id: UUID, user_id: UUID
    ) -> list[dict[str, Any]]:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                """
                SELECT * FROM conversations
                WHERE team_id = %s AND user_id = %s
                ORDER BY updated_at DESC
                LIMIT 100
                """,
                (team_id, user_id),
            )
            return list(await cur.fetchall())

    async def create_conversation(
        self, *, team_id: UUID, user_id: UUID, title: str
    ) -> dict[str, Any]:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                """
                INSERT INTO conversations (team_id, user_id, title)
                VALUES (%s, %s, %s)
                RETURNING *
                """,
                (team_id, user_id, title),
            )
            row = await cur.fetchone()
            await conn.commit()
            assert row is not None
            return row

    async def get_conversation_by_id(
        self, conv_id: UUID
    ) -> dict[str, Any] | None:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                "SELECT * FROM conversations WHERE id = %s", (conv_id,)
            )
            return await cur.fetchone()

    async def rename_conversation(
        self, *, conv_id: UUID, title: str
    ) -> dict[str, Any] | None:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                """
                UPDATE conversations
                SET title = %s, updated_at = NOW()
                WHERE id = %s
                RETURNING *
                """,
                (title, conv_id),
            )
            row = await cur.fetchone()
            await conn.commit()
            return row

    async def delete_conversation(self, *, conv_id: UUID) -> None:
        async with self._get_pool().connection() as conn:
            await conn.execute("DELETE FROM conversations WHERE id = %s", (conv_id,))
            await conn.commit()

    async def list_conversation_messages(
        self, *, conversation_id: UUID
    ) -> list[dict[str, Any]]:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                """
                SELECT * FROM conversation_messages
                WHERE conversation_id = %s
                ORDER BY created_at ASC
                """,
                (conversation_id,),
            )
            return list(await cur.fetchall())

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
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                """
                INSERT INTO conversation_messages (
                    conversation_id, role, content, citations_json, locked_docs_json, crag_meta_json
                )
                VALUES (%s, %s, %s, %s::jsonb, %s::jsonb, %s::jsonb)
                RETURNING *
                """,
                (
                    conversation_id,
                    role,
                    content,
                    json.dumps(citations_json, default=str),
                    json.dumps(locked_docs_json, default=str),
                    json.dumps(crag_meta_json, default=str) if crag_meta_json is not None else None,
                ),
            )
            row = await cur.fetchone()
            await conn.execute(
                "UPDATE conversations SET updated_at = NOW() WHERE id = %s",
                (conversation_id,),
            )
            await conn.commit()
            assert row is not None
            return row
