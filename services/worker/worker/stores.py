"""Production store adapters and protocols for the TeamVault ingestion worker."""

from __future__ import annotations

import asyncio
import json
from typing import Any, Protocol
from uuid import UUID

import boto3
import redis.asyncio as aioredis
from botocore.client import Config
from neo4j import AsyncDriver, AsyncGraphDatabase
from openfga_sdk.client import ClientConfiguration, OpenFgaClient
from openfga_sdk.client.models import ClientTuple, ClientWriteRequest
from openfga_sdk.exceptions import ApiException
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool
from qdrant_client import AsyncQdrantClient, models

from worker.config import WorkerSettings


class WorkerPostgresProtocol(Protocol):
    async def fetch_and_dispatch_outbox(
        self, *, batch_size: int, publish_fn: Any
    ) -> int: ...
    async def get_document(self, doc_id: UUID) -> dict[str, Any] | None: ...
    async def update_document_status(
        self,
        *,
        doc_id: UUID,
        status: str,
        page_count: int | None = None,
        chunk_count: int | None = None,
        error_message: str | None = None,
    ) -> dict[str, Any] | None: ...


class WorkerMinIOProtocol(Protocol):
    async def download_bytes(self, file_key: str) -> bytes: ...


class WorkerQdrantProtocol(Protocol):
    async def upsert_chunks(self, points: list[dict[str, Any]]) -> None: ...


class WorkerNeo4jProtocol(Protocol):
    async def upsert_document_graph(
        self,
        *,
        doc_id: UUID,
        team_id: UUID,
        visibility: str,
        entities: list[dict[str, Any]],
        relations: list[dict[str, Any]],
    ) -> None: ...


class WorkerOpenFGAProtocol(Protocol):
    async def write_document_initial_tuples(
        self, *, doc_id: UUID, team_id: UUID, owner_id: UUID, visibility: str
    ) -> None: ...


class WorkerRedisProtocol(Protocol):
    async def xadd_ingestion_event(self, fields: dict[str, str]) -> str: ...
    async def ensure_consumer_group(self) -> None: ...
    async def read_stream_batch(
        self, *, consumer_name: str, count: int = 5, block_ms: int = 1000
    ) -> list[tuple[str, dict[str, str]]]: ...
    async def ack_stream_message(self, message_id: str) -> None: ...
    async def send_to_dlq(self, *, payload: dict[str, Any], error_message: str) -> str: ...
    async def publish_document_status(
        self,
        *,
        owner_id: UUID,
        doc_id: UUID,
        status: str,
        page_count: int | None,
        error_message: str | None,
    ) -> None: ...


class WorkerPostgresStore:
    """Async PostgreSQL repository for outbox relay and document ingestion state."""

    def __init__(self, database_url: str) -> None:
        self._database_url = database_url
        self._pool: AsyncConnectionPool | None = None

    async def open(self) -> None:
        if self._pool is None:
            self._pool = AsyncConnectionPool(
                conninfo=self._database_url,
                min_size=1,
                max_size=8,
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
            raise RuntimeError("WorkerPostgresStore pool not opened.")
        return self._pool

    async def fetch_and_dispatch_outbox(self, *, batch_size: int, publish_fn: Any) -> int:
        """Atomically lock pending outbox rows with SKIP LOCKED, publish, and mark dispatched."""
        dispatched = 0
        async with self._get_pool().connection() as conn, conn.transaction():
                cur = await conn.execute(
                    """
                    SELECT id, aggregate_type, aggregate_id, event_type,
                           payload_json, idempotency_key, retry_count
                    FROM outbox_events
                    WHERE processed_at IS NULL AND status = 'PENDING'
                    ORDER BY created_at ASC
                    LIMIT %s
                    FOR UPDATE SKIP LOCKED
                    """,
                    (batch_size,),
                )
                rows = list(await cur.fetchall())
                for row in rows:
                    try:
                        await publish_fn(
                            {
                                "event_id": str(row["id"]),
                                "aggregate_type": str(row["aggregate_type"]),
                                "aggregate_id": str(row["aggregate_id"]),
                                "event_type": str(row["event_type"]),
                                "payload_json": json.dumps(row["payload_json"]),
                                "idempotency_key": str(row["idempotency_key"]),
                            }
                        )
                        await conn.execute(
                            """
                            UPDATE outbox_events
                            SET status = 'DISPATCHED', processed_at = NOW(), last_error = NULL
                            WHERE id = %s
                            """,
                            (row["id"],),
                        )
                        dispatched += 1
                    except Exception as exc:  # noqa: BLE001
                        await conn.execute(
                            """
                            UPDATE outbox_events
                            SET retry_count = retry_count + 1,
                                last_error = %s,
                                status = CASE WHEN retry_count + 1 >= 10 THEN 'FAILED' ELSE 'PENDING' END
                            WHERE id = %s
                            """,
                            (str(exc)[:500], row["id"]),
                        )
        return dispatched

    async def get_document(self, doc_id: UUID) -> dict[str, Any] | None:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute("SELECT * FROM documents WHERE id = %s", (doc_id,))
            return await cur.fetchone()

    async def update_document_status(
        self,
        *,
        doc_id: UUID,
        status: str,
        page_count: int | None = None,
        chunk_count: int | None = None,
        error_message: str | None = None,
    ) -> dict[str, Any] | None:
        async with self._get_pool().connection() as conn:
            cur = await conn.execute(
                """
                UPDATE documents
                SET status = %s,
                    page_count = COALESCE(%s, page_count),
                    chunk_count = COALESCE(%s, chunk_count),
                    error_message = %s,
                    updated_at = NOW()
                WHERE id = %s
                RETURNING *
                """,
                (status, page_count, chunk_count, error_message, doc_id),
            )
            row = await cur.fetchone()
            await conn.commit()
            return row


class WorkerMinIOStore:
    """Downloads raw document binaries from MinIO S3 bucket."""

    def __init__(self, settings: WorkerSettings) -> None:
        self._bucket = settings.minio_bucket
        self._client = boto3.client(
            "s3",
            endpoint_url=settings.minio_endpoint,
            aws_access_key_id=settings.minio_root_user,
            aws_secret_access_key=settings.minio_root_password,
            region_name=settings.minio_region,
            use_ssl=settings.minio_use_ssl,
            config=Config(signature_version="s3v4"),
        )

    def _download_sync(self, file_key: str) -> bytes:
        resp = self._client.get_object(Bucket=self._bucket, Key=file_key)
        return bytes(resp["Body"].read())

    async def download_bytes(self, file_key: str) -> bytes:
        return await asyncio.to_thread(self._download_sync, file_key)


class WorkerQdrantStore:
    """Upserts deterministic hybrid (dense + sparse BM25) chunk points to Qdrant."""

    def __init__(self, settings: WorkerSettings) -> None:
        self._url = settings.qdrant_url
        self._api_key = settings.qdrant_api_key or None
        self._collection = settings.qdrant_collection
        self._client: AsyncQdrantClient | None = None

    async def open(self) -> None:
        if self._client is None:
            self._client = AsyncQdrantClient(url=self._url, api_key=self._api_key)

    async def close(self) -> None:
        if self._client is not None:
            await self._client.close()
            self._client = None

    async def upsert_chunks(self, points: list[dict[str, Any]]) -> None:
        if not points:
            return
        if self._client is None:
            await self.open()
        assert self._client is not None
        qdrant_points = [
            models.PointStruct(
                id=str(pt["point_id"]),
                vector={
                    "dense": pt["dense_vector"],
                    "bm25_sparse": models.SparseVector(
                        indices=pt["sparse_indices"],
                        values=pt["sparse_values"],
                    ),
                },
                payload=pt["payload"],
            )
            for pt in points
        ]
        await self._client.upsert(collection_name=self._collection, points=qdrant_points)


class WorkerNeo4jStore:
    """Writes extracted entities and document-tagged RELATES_TO edges using MERGE."""

    def __init__(self, settings: WorkerSettings) -> None:
        self._uri = settings.neo4j_uri
        self._auth = (settings.neo4j_user, settings.neo4j_password)
        self._driver: AsyncDriver | None = None

    async def open(self) -> None:
        if self._driver is None:
            self._driver = AsyncGraphDatabase.driver(self._uri, auth=self._auth)

    async def close(self) -> None:
        if self._driver is not None:
            await self._driver.close()
            self._driver = None

    async def upsert_document_graph(
        self,
        *,
        doc_id: UUID,
        team_id: UUID,
        visibility: str,
        entities: list[dict[str, Any]],
        relations: list[dict[str, Any]],
    ) -> None:
        if self._driver is None:
            await self.open()
        assert self._driver is not None

        async with self._driver.session() as session:
            await session.run(
                """
                MERGE (d:Document {doc_id: $doc_id})
                SET d.team_id = $team_id, d.visibility = $visibility
                """,
                doc_id=str(doc_id),
                team_id=str(team_id),
                visibility=visibility,
            )
            if entities:
                await session.run(
                    """
                    UNWIND $entities AS ent
                    MERGE (e:Entity {id: ent.id})
                    SET e.name = ent.name,
                        e.type = ent.type,
                        e.team_id = $team_id
                    """,
                    entities=entities,
                    team_id=str(team_id),
                )
            if relations:
                await session.run(
                    """
                    UNWIND $relations AS rel
                    MATCH (src:Entity {id: rel.source_id})
                    MATCH (dst:Entity {id: rel.target_id})
                    MERGE (src)-[r:RELATES_TO {
                        type: rel.type,
                        doc_id: $doc_id,
                        team_id: $team_id
                    }]->(dst)
                    SET r.visibility = $visibility,
                        r.page_number = rel.page_number,
                        r.section_title = rel.section_title,
                        r.evidence = rel.evidence
                    """,
                    relations=relations,
                    doc_id=str(doc_id),
                    team_id=str(team_id),
                    visibility=visibility,
                )


class WorkerOpenFGAStore:
    """Idempotently writes initial document owner and team#member public_viewer tuples."""

    def __init__(self, settings: WorkerSettings) -> None:
        self._settings = settings
        self._client: OpenFgaClient | None = None

    async def open(self) -> None:
        if self._client is None:
            self._client = OpenFgaClient(
                ClientConfiguration(
                    api_url=self._settings.openfga_api_url,
                    store_id=self._settings.openfga_store_id or None,
                    authorization_model_id=self._settings.openfga_model_id or None,
                )
            )

    async def close(self) -> None:
        if self._client is not None:
            await self._client.close()
            self._client = None

    async def _ensure_client(self) -> OpenFgaClient:
        if self._client is None:
            await self.open()
        assert self._client is not None
        if not self._client.get_store_id():
            stores = await self._client.list_stores()
            for store in stores.stores or []:
                if store.name == self._settings.openfga_store_name:
                    self._client.set_store_id(store.id)
                    break
        if self._client.get_store_id() and not self._client.get_authorization_model_id():
            latest = await self._client.read_latest_authorization_model()
            if latest and latest.authorization_model:
                self._client.set_authorization_model_id(latest.authorization_model.id)
        return self._client

    async def write_document_initial_tuples(
        self, *, doc_id: UUID, team_id: UUID, owner_id: UUID, visibility: str
    ) -> None:
        client = await self._ensure_client()
        tuples = [
            ClientTuple(
                user=f"user:{owner_id}",
                relation="owner",
                object=f"document:{doc_id}",
            ),
            ClientTuple(
                user=f"team:{team_id}",
                relation="team",
                object=f"document:{doc_id}",
            ),
        ]
        if visibility == "public":
            tuples.append(
                ClientTuple(
                    user=f"team:{team_id}#member",
                    relation="public_viewer",
                    object=f"document:{doc_id}",
                )
            )
        for tup in tuples:
            try:
                await client.write(ClientWriteRequest(writes=[tup]))
            except ApiException as exc:
                msg = str(exc).lower()
                if "already exists" in msg or "cannot write a tuple" in msg:
                    continue
                raise


class WorkerRedisStore:
    """Async Redis Streams producer/consumer, DLQ, and Pub/Sub status notifier."""

    def __init__(self, settings: WorkerSettings) -> None:
        self._settings = settings
        self._client: aioredis.Redis | None = None

    async def open(self) -> None:
        if self._client is None:
            self._client = aioredis.from_url(self._settings.redis_url, decode_responses=True)

    async def close(self) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    def _get_client(self) -> aioredis.Redis:
        if self._client is None:
            self._client = aioredis.from_url(self._settings.redis_url, decode_responses=True)
        return self._client

    async def xadd_ingestion_event(self, fields: dict[str, str]) -> str:
        client = self._get_client()
        msg_id = await client.xadd(self._settings.redis_stream_key, fields)  # type: ignore[arg-type]
        return str(msg_id)

    async def ensure_consumer_group(self) -> None:
        client = self._get_client()
        try:
            await client.xgroup_create(
                name=self._settings.redis_stream_key,
                groupname=self._settings.redis_consumer_group,
                id="0",
                mkstream=True,
            )
        except Exception as exc:
            if "BUSYGROUP" not in str(exc):
                raise

    async def read_stream_batch(
        self, *, consumer_name: str, count: int = 5, block_ms: int = 1000
    ) -> list[tuple[str, dict[str, str]]]:
        client = self._get_client()
        resp = await client.xreadgroup(
            groupname=self._settings.redis_consumer_group,
            consumername=consumer_name,
            streams={self._settings.redis_stream_key: ">"},
            count=count,
            block=block_ms,
        )
        items: list[tuple[str, dict[str, str]]] = []
        for _stream_name, entries in resp:
            for msg_id, fields in entries:
                items.append((str(msg_id), dict(fields)))
        return items

    async def ack_stream_message(self, message_id: str) -> None:
        client = self._get_client()
        await client.xack(
            self._settings.redis_stream_key,
            self._settings.redis_consumer_group,
            message_id,
        )

    async def send_to_dlq(self, *, payload: dict[str, Any], error_message: str) -> str:
        client = self._get_client()
        msg_id = await client.xadd(
            self._settings.redis_dlq_key,
            {
                "payload_json": json.dumps(payload, default=str),
                "error_message": error_message[:1000],
            },
        )
        return str(msg_id)

    async def publish_document_status(
        self,
        *,
        owner_id: UUID,
        doc_id: UUID,
        status: str,
        page_count: int | None,
        error_message: str | None,
    ) -> None:
        client = self._get_client()
        envelope = json.dumps(
            {
                "event": "document_status_changed",
                "data": {
                    "doc_id": str(doc_id),
                    "status": status,
                    "page_count": page_count,
                    "error_message": error_message,
                },
            }
        )
        await client.publish(f"teamvault:notifications:{owner_id}", envelope)
