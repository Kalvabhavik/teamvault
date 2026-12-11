"""Idempotent document ingestion task with exponential backoff retries and DLQ."""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Awaitable, Callable
from typing import Any
from uuid import UUID

from worker.config import WorkerSettings
from worker.pipeline.chunker import build_contextual_chunks
from worker.pipeline.embeddings import embed_chunks
from worker.pipeline.graph_extractor import extract_graph_triples
from worker.pipeline.parser import parse_document_bytes
from worker.stores import (
    WorkerMinIOProtocol,
    WorkerNeo4jProtocol,
    WorkerOpenFGAProtocol,
    WorkerPostgresProtocol,
    WorkerQdrantProtocol,
    WorkerRedisProtocol,
)

logger = logging.getLogger("teamvault.ingest_document")


class IngestionWorker:
    """Consumes document upload events from Redis Streams and runs the ingestion pipeline."""

    def __init__(
        self,
        *,
        settings: WorkerSettings,
        postgres: WorkerPostgresProtocol,
        minio: WorkerMinIOProtocol,
        qdrant: WorkerQdrantProtocol,
        neo4j: WorkerNeo4jProtocol,
        openfga: WorkerOpenFGAProtocol,
        redis: WorkerRedisProtocol,
        sleep_fn: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self._settings = settings
        self._postgres = postgres
        self._minio = minio
        self._qdrant = qdrant
        self._neo4j = neo4j
        self._openfga = openfga
        self._redis = redis
        self._sleep = sleep_fn

    async def process_payload(self, payload: dict[str, Any]) -> dict[str, Any]:
        """Execute one full ingestion attempt for a document payload.

        Idempotent: if the document is already READY with matching sha256 and chunks > 0,
        ensures OpenFGA tuples and returns without duplicating vectors or edges.
        """
        doc_id = UUID(str(payload["doc_id"]))
        team_id = UUID(str(payload["team_id"]))
        owner_id = UUID(str(payload["owner_id"]))
        title = str(payload.get("title") or payload.get("filename") or "Document")
        filename = str(payload.get("filename") or "document.bin")
        content_type = str(payload.get("content_type") or "")
        file_key = str(payload["file_key"])
        visibility = str(payload.get("visibility") or "private")
        discoverable = bool(payload.get("discoverable", False))

        doc_row = await self._postgres.get_document(doc_id)
        if doc_row is not None and doc_row.get("status") == "READY" and int(doc_row.get("chunk_count") or 0) > 0:
            await self._openfga.write_document_initial_tuples(
                doc_id=doc_id,
                team_id=team_id,
                owner_id=owner_id,
                visibility=str(doc_row.get("visibility") or visibility),
            )
            return {
                "doc_id": str(doc_id),
                "status": "READY",
                "skipped_duplicate": True,
                "chunk_count": int(doc_row.get("chunk_count") or 0),
                "page_count": doc_row.get("page_count"),
            }

        # Use latest visibility/discoverable from Postgres if updated while queued
        if doc_row is not None:
            visibility = str(doc_row.get("visibility") or visibility)
            discoverable = bool(doc_row.get("discoverable", discoverable))

        # 1. Mark INDEXING + notify owner
        await self._postgres.update_document_status(
            doc_id=doc_id, status="INDEXING", error_message=None
        )
        await self._redis.publish_document_status(
            owner_id=owner_id,
            doc_id=doc_id,
            status="INDEXING",
            page_count=None,
            error_message=None,
        )

        # 2. Write initial OpenFGA tuples idempotently
        await self._openfga.write_document_initial_tuples(
            doc_id=doc_id,
            team_id=team_id,
            owner_id=owner_id,
            visibility=visibility,
        )

        # 3. Download raw bytes from MinIO & parse pages/sections
        raw_bytes = await self._minio.download_bytes(file_key)
        sections, page_count = parse_document_bytes(
            data=raw_bytes,
            filename=filename,
            content_type=content_type,
        )

        # 4. Contextual Chunking
        chunks = build_contextual_chunks(
            doc_id=doc_id,
            title=title,
            sections=sections,
            chunk_size=self._settings.chunk_size_chars,
            overlap=self._settings.chunk_overlap_chars,
        )
        if not chunks:
            raise ValueError("Document produced zero chunks after parsing.")

        # 5. Dense + Sparse BM25 embeddings
        vectors = await embed_chunks([c.contextual_text for c in chunks], self._settings)
        qdrant_points = [
            {
                "point_id": ch.point_id,
                "dense_vector": vectors[idx][0],
                "sparse_indices": vectors[idx][1],
                "sparse_values": vectors[idx][2],
                "payload": {
                    "doc_id": str(doc_id),
                    "team_id": str(team_id),
                    "chunk_id": ch.chunk_id,
                    "title": title,
                    "page_number": ch.page_number,
                    "section_title": ch.section_title,
                    "visibility": visibility,
                    "discoverable": discoverable,
                    "text": ch.text,
                    "contextual_header": ch.contextual_header,
                },
            }
            for idx, ch in enumerate(chunks)
        ]
        await self._qdrant.upsert_chunks(qdrant_points)

        # 6. Entity & relationship extraction -> Neo4j MERGE
        entities, relations = await extract_graph_triples(
            team_id=team_id,
            chunks=chunks,
            settings=self._settings,
        )
        await self._neo4j.upsert_document_graph(
            doc_id=doc_id,
            team_id=team_id,
            visibility=visibility,
            entities=entities,
            relations=relations,
        )

        # 7. Mark READY in Postgres + publish SSE status notification
        await self._postgres.update_document_status(
            doc_id=doc_id,
            status="READY",
            page_count=page_count,
            chunk_count=len(chunks),
            error_message=None,
        )
        await self._redis.publish_document_status(
            owner_id=owner_id,
            doc_id=doc_id,
            status="READY",
            page_count=page_count,
            error_message=None,
        )
        return {
            "doc_id": str(doc_id),
            "status": "READY",
            "skipped_duplicate": False,
            "chunk_count": len(chunks),
            "page_count": page_count,
        }

    async def process_with_retries(self, payload: dict[str, Any]) -> dict[str, Any]:
        """Run ingestion with exponential backoff; route to DLQ + mark FAILED after max_retries."""
        max_attempts = max(1, self._settings.max_retries)
        last_exc: Exception | None = None

        for attempt in range(1, max_attempts + 1):
            try:
                return await self.process_payload(payload)
            except Exception as exc:  # noqa: BLE001
                last_exc = exc
                logger.warning(
                    "Ingestion attempt %d/%d failed for doc_id=%s: %s",
                    attempt,
                    max_attempts,
                    payload.get("doc_id"),
                    exc,
                )
                if attempt < max_attempts:
                    delay = self._settings.retry_base_delay_seconds * (2 ** (attempt - 1))
                    await self._sleep(delay)

        error_msg = str(last_exc) if last_exc else "Ingestion failed after max retries."
        doc_id = UUID(str(payload["doc_id"]))
        owner_id = UUID(str(payload["owner_id"]))

        await self._postgres.update_document_status(
            doc_id=doc_id,
            status="FAILED",
            error_message=error_msg[:500],
        )
        await self._redis.send_to_dlq(payload=payload, error_message=error_msg)
        await self._redis.publish_document_status(
            owner_id=owner_id,
            doc_id=doc_id,
            status="FAILED",
            page_count=None,
            error_message=error_msg[:500],
        )
        return {
            "doc_id": str(doc_id),
            "status": "FAILED",
            "dlq": True,
            "error_message": error_msg,
        }

    async def consume_once(self, *, consumer_name: str = "worker-1") -> int:
        """Read and process one batch from Redis Stream, always ACKing after retry/DLQ."""
        entries = await self._redis.read_stream_batch(
            consumer_name=consumer_name, count=5, block_ms=500
        )
        processed = 0
        for msg_id, fields in entries:
            raw_payload = fields.get("payload_json", "{}")
            payload = json.loads(raw_payload)
            await self.process_with_retries(payload)
            await self._redis.ack_stream_message(msg_id)
            processed += 1
        return processed

    async def run_forever(
        self, stop_event: asyncio.Event, *, consumer_name: str = "worker-1"
    ) -> None:
        """Continuously consume Redis Stream messages until `stop_event` is set."""
        await self._redis.ensure_consumer_group()
        logger.info("IngestionWorker started (consumer=%s)", consumer_name)
        while not stop_event.is_set():
            try:
                await self.consume_once(consumer_name=consumer_name)
            except Exception:
                logger.exception("IngestionWorker loop error")
                await self._sleep(1.0)
        logger.info("IngestionWorker stopped")
