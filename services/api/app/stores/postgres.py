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
                min_size=1,
                max_size=10,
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
