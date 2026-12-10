"""Self-contained local live-demo entrypoint (runs full Team-RAG without Docker).

Uses the real FastAPI app, PEP security gate, CRAG pipeline, Hybrid + GraphRAG
retrieval, SSE streaming, and real document parser/chunker/embedder backed by
in-memory protocol adapters and an automatic background outbox ingestion loop.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import sys
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

from fastapi import FastAPI

_API_ROOT = Path(__file__).resolve().parents[1]
_WORKER_ROOT = Path(__file__).resolve().parents[2] / "worker"
if str(_API_ROOT) not in sys.path:
    sys.path.insert(0, str(_API_ROOT))

from app.core.config import Settings  # noqa: E402
from app.core.rate_limit import SlidingWindowRateLimiter  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.core.telemetry import LangfuseTracker  # noqa: E402
from app.dependencies import ServiceContainer  # noqa: E402
from app.main import create_app  # noqa: E402
from app.services.embeddings import deterministic_dense_embedding  # noqa: E402
from tests.fakes import (  # noqa: E402
    FakeMinIOStore,
    FakeNeo4jStore,
    FakeOpenFGAStore,
    FakePostgresStore,
    FakeQdrantStore,
    FakeRedisStore,
    InMemoryRateLimiterBackend,
)

if str(_WORKER_ROOT) not in sys.path:
    sys.path.append(str(_WORKER_ROOT))

from worker.pipeline.chunker import build_contextual_chunks  # noqa: E402
from worker.pipeline.graph_extractor import _heuristic_extract  # noqa: E402
from worker.pipeline.parser import parse_document_bytes  # noqa: E402

logger = logging.getLogger("teamrag.local_demo")


async def _ingest_document_from_event(
    container: ServiceContainer, payload: dict[str, Any]
) -> None:
    doc_id = UUID(str(payload["doc_id"]))
    team_id = UUID(str(payload["team_id"]))
    owner_id = UUID(str(payload["owner_id"]))
    title = str(payload.get("title") or payload.get("filename") or "Document")
    filename = str(payload.get("filename") or "document.bin")
    content_type = str(payload.get("content_type") or "text/plain")
    file_key = str(payload["file_key"])

    pg: FakePostgresStore = container.postgres  # type: ignore[assignment]
    fga: FakeOpenFGAStore = container.openfga  # type: ignore[assignment]
    qdrant: FakeQdrantStore = container.qdrant  # type: ignore[assignment]
    neo4j: FakeNeo4jStore = container.neo4j  # type: ignore[assignment]
    minio: FakeMinIOStore = container.minio  # type: ignore[assignment]
    redis: FakeRedisStore = container.redis  # type: ignore[assignment]

    doc_row = pg.documents.get(doc_id)
    if doc_row is None:
        return

    visibility = str(doc_row["visibility"])
    discoverable = bool(doc_row["discoverable"])

    doc_row["status"] = "INDEXING"
    doc_row["updated_at"] = datetime.now(UTC)
    await redis.publish_notification(
        user_id=owner_id,
        event_type="document_status_changed",
        data={
            "doc_id": str(doc_id),
            "status": "INDEXING",
            "page_count": None,
            "error_message": None,
        },
    )

    try:
        raw_bytes, _ = minio.objects[file_key]
        sections, page_count = parse_document_bytes(
            data=raw_bytes, filename=filename, content_type=content_type
        )
        chunks = build_contextual_chunks(doc_id=doc_id, title=title, sections=sections)

        await fga.write_document_initial_tuples(
            doc_id=doc_id, team_id=team_id, owner_id=owner_id, visibility=visibility
        )

        # Remove prior chunks for idempotency
        qdrant.points = [p for p in qdrant.points if p["doc_id"] != str(doc_id)]
        for ch in chunks:
            dense = deterministic_dense_embedding(ch.contextual_text, dim=container.settings.qdrant_dense_dim)
            qdrant.add_chunk(
                chunk_id=ch.chunk_id,
                doc_id=doc_id,
                team_id=team_id,
                title=title,
                page_number=ch.page_number,
                section_title=ch.section_title,
                visibility=visibility,
                discoverable=discoverable,
                text=ch.text,
                dense_vector=dense,
            )

        entities, relations = _heuristic_extract(team_id=team_id, chunks=chunks)
        id_to_name = {e["id"]: e["name"] for e in entities}
        neo4j.edges = [e for e in neo4j.edges if e["doc_id"] != str(doc_id)]
        for rel in relations:
            src_name = id_to_name.get(rel["source_id"])
            dst_name = id_to_name.get(rel["target_id"])
            if src_name and dst_name:
                neo4j.add_edge(
                    doc_id=doc_id,
                    team_id=team_id,
                    visibility=visibility,
                    source_name=src_name,
                    relation_type=rel["type"],
                    target_name=dst_name,
                    evidence=rel.get("evidence", ""),
                )

        doc_row["status"] = "READY"
        doc_row["page_count"] = page_count
        doc_row["chunk_count"] = len(chunks)
        doc_row["error_message"] = None
        doc_row["updated_at"] = datetime.now(UTC)

        await redis.publish_notification(
            user_id=owner_id,
            event_type="document_status_changed",
            data={
                "doc_id": str(doc_id),
                "status": "READY",
                "page_count": page_count,
                "error_message": None,
            },
        )
    except Exception as exc:  # noqa: BLE001
        logger.exception("Local demo ingestion failed for doc %s", doc_id)
        doc_row["status"] = "FAILED"
        doc_row["error_message"] = str(exc)
        doc_row["updated_at"] = datetime.now(UTC)
        await redis.publish_notification(
            user_id=owner_id,
            event_type="document_status_changed",
            data={
                "doc_id": str(doc_id),
                "status": "FAILED",
                "page_count": None,
                "error_message": str(exc),
            },
        )


async def _seed_demo_data(container: ServiceContainer) -> None:
    pg: FakePostgresStore = container.postgres  # type: ignore[assignment]
    fga: FakeOpenFGAStore = container.openfga  # type: ignore[assignment]
    minio: FakeMinIOStore = container.minio  # type: ignore[assignment]

    alice = await pg.create_user(
        email="alice@college.edu",
        password_hash=hash_password("password123"),
        display_name="Prof. Alice Rao",
    )
    bob = await pg.create_user(
        email="bob@college.edu",
        password_hash=hash_password("password123"),
        display_name="Bob Student",
    )

    team = await pg.create_team(
        name="CS-301 Distributed Systems",
        slug="cs-301-dist-sys",
        creator_id=alice["id"],
    )
    await fga.write_team_membership(team_id=team["id"], user_id=alice["id"], role="admin")
    await pg.add_team_member(team_id=team["id"], user_id=bob["id"], role="member")
    await fga.write_team_membership(team_id=team["id"], user_id=bob["id"], role="member")

    public_bytes = (
        "# CS-301 Distributed Systems Public Syllabus\n\n"
        "## Course Overview & Architecture Topics\n"
        "This course covers Redis Streams, the Transactional Outbox Pattern, OpenFGA Zanzibar "
        "authorization, Qdrant Hybrid Search (Dense + BM25), Neo4j GraphRAG, and Corrective RAG (CRAG).\n\n"
        "## Office Hours & Grading Overview\n"
        "Office hours are held every Wednesday at 3:00 PM in Room 402. "
        "The final grade consists of 40% Distributed Labs, 30% Midterm Exam, and 30% Team RAG Project.\n"
    ).encode("utf-8")

    private_bytes = (
        "# Prof. Rao Private Grading Rubric & Escalation Matrix\n\n"
        "## Confidential Rubric Weights & Bonus Criteria\n"
        "Zero-Leakage PEP verification awards 25 bonus points. Transactional Outbox recovery awards 15 points.\n\n"
        "## Direct Escalation Contact & Waiver Code\n"
        "For emergency lab deadline extensions, use waiver code DIST-2026-WAIVER and contact "
        "Prof. Alice Rao directly at extension 8842 or emergency-cs301@college.edu.\n"
    ).encode("utf-8")

    docs_to_seed = [
        ("CS301_Public_Syllabus.md", "CS-301 Public Syllabus", "public", False, public_bytes),
        (
            "Prof_Rao_Private_Grading_Rubric.md",
            "Prof. Rao Private Grading Rubric",
            "private",
            True,
            private_bytes,
        ),
    ]

    for fname, title, vis, disc, data in docs_to_seed:
        doc_id = uuid4()
        sha = hashlib.sha256(data).hexdigest()
        fkey = f"{team['id']}/{doc_id}/{fname}"
        await minio.upload_bytes(file_key=fkey, data=data, content_type="text/markdown")
        await pg.create_document_with_outbox(
            doc_id=doc_id,
            team_id=team["id"],
            owner_id=alice["id"],
            title=title,
            filename=fname,
            content_type="text/markdown",
            file_size_bytes=len(data),
            file_key=fkey,
            sha256=sha,
            visibility=vis,
            discoverable=disc,
            idempotency_key=f"seed:{doc_id}:{sha}",
        )

    for ev in pg.outbox_events:
        if ev["processed_at"] is None:
            ev["processed_at"] = datetime.now(UTC)
            ev["status"] = "PROCESSED"
            await _ingest_document_from_event(container, ev["payload_json"])


def create_demo_app() -> FastAPI:
    """Build FastAPI app wired to in-memory stores + live background ingestion."""
    settings = Settings(
        environment="local-demo",
        discovery_score_threshold=0.10,
        crag_pass_threshold=0.16,
        crag_ambiguous_threshold=0.07,
    )
    pg = FakePostgresStore()
    fga = FakeOpenFGAStore()
    qdrant = FakeQdrantStore()
    neo4j = FakeNeo4jStore()
    minio = FakeMinIOStore()
    redis = FakeRedisStore()
    container = ServiceContainer(
        settings=settings,
        postgres=pg,
        openfga=fga,
        qdrant=qdrant,
        neo4j=neo4j,
        minio=minio,
        redis=redis,
        rate_limiter=SlidingWindowRateLimiter(backend=InMemoryRateLimiterBackend()),
        langfuse=LangfuseTracker(settings),
    )

    inner_app = create_app(settings=settings, container=container)

    @asynccontextmanager
    async def demo_lifespan(app_inst: FastAPI):
        await _seed_demo_data(container)
        stop_event = asyncio.Event()

        async def _outbox_loop() -> None:
            while not stop_event.is_set():
                for ev in list(pg.outbox_events):
                    if ev["processed_at"] is None:
                        ev["processed_at"] = datetime.now(UTC)
                        ev["status"] = "PROCESSED"
                        await _ingest_document_from_event(container, ev["payload_json"])
                try:
                    await asyncio.wait_for(stop_event.wait(), timeout=0.25)
                except TimeoutError:
                    pass

        task = asyncio.create_task(_outbox_loop())
        try:
            yield
        finally:
            stop_event.set()
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

    # Attach startup/shutdown hooks cleanly without replacing inner routes
    inner_app.router.lifespan_context = demo_lifespan
    return inner_app


app = create_demo_app()
