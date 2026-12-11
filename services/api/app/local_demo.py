"""Self-contained local live-demo entrypoint (runs full TeamVault without Docker).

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

from app.core.config import Settings
from app.core.rate_limit import SlidingWindowRateLimiter
from app.core.security import hash_password
from app.core.telemetry import LangfuseTracker
from app.dependencies import ServiceContainer
from app.main import create_app
from app.services.embeddings import deterministic_dense_embedding
from tests.fakes import (
    FakeMinIOStore,
    FakeNeo4jStore,
    FakeOpenFGAStore,
    FakePostgresStore,
    FakeQdrantStore,
    FakeRedisStore,
    InMemoryRateLimiterBackend,
)

_WORKER_SITE = (
    _WORKER_ROOT / ".venv" / "lib" / "python3.12" / "site-packages"
)
if str(_WORKER_ROOT) not in sys.path:
    sys.path.append(str(_WORKER_ROOT))
if _WORKER_SITE.exists() and str(_WORKER_SITE) not in sys.path:
    sys.path.append(str(_WORKER_SITE))

from worker.pipeline.chunker import build_contextual_chunks
from worker.pipeline.graph_extractor import _heuristic_extract
from worker.pipeline.parser import parse_document_bytes

logger = logging.getLogger("teamvault.local_demo")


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
        forked_from = payload.get("forked_from_doc_id")
        existing_points = (
            [p for p in qdrant.points if p["doc_id"] == str(forked_from)]
            if forked_from
            else []
        )

        if existing_points:
            await fga.write_document_initial_tuples(
                doc_id=doc_id, team_id=team_id, owner_id=owner_id, visibility=visibility
            )
            qdrant.points = [p for p in qdrant.points if p["doc_id"] != str(doc_id)]
            for idx, src_pt in enumerate(existing_points):
                qdrant.add_chunk(
                    chunk_id=f"{doc_id}-clone-{idx}",
                    doc_id=doc_id,
                    team_id=team_id,
                    title=title,
                    page_number=int(src_pt.get("page_number") or 1),
                    section_title=str(src_pt.get("section_title") or "General"),
                    visibility=visibility,
                    discoverable=discoverable,
                    text=str(src_pt["text"]),
                    dense_vector=list(src_pt["dense_vector"]),
                )
            src_edges = [e for e in neo4j.edges if e["doc_id"] == str(forked_from)]
            neo4j.edges = [e for e in neo4j.edges if e["doc_id"] != str(doc_id)]
            for e in src_edges:
                neo4j.add_edge(
                    doc_id=doc_id,
                    team_id=team_id,
                    visibility=visibility,
                    source_name=e["source_name"],
                    relation_type=e["relation_type"],
                    target_name=e["target_name"],
                    evidence=e.get("evidence", ""),
                )
            page_count = max(
                (int(p.get("page_number") or 1) for p in existing_points), default=1
            )
            chunk_count = len(existing_points)
        else:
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
                dense = deterministic_dense_embedding(
                    ch.contextual_text, dim=container.settings.qdrant_dense_dim
                )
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
            chunk_count = len(chunks)

        doc_row["status"] = "READY"
        doc_row["page_count"] = page_count
        doc_row["chunk_count"] = chunk_count
        doc_row["error_message"] = None
        doc_row["updated_at"] = datetime.now(UTC)
        await container.perm_cache.invalidate_team_user(team_id=team_id)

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
    except Exception as exc:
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

    lab_team = await pg.create_team(
        name="AI-402 Systems Lab",
        slug="ai-402-systems-lab",
        creator_id=alice["id"],
    )
    await fga.write_team_membership(
        team_id=lab_team["id"], user_id=alice["id"], role="admin"
    )

    public_bytes = (
        b"# CS-301 Distributed Systems Public Syllabus\n\n"
        b"## Course Overview & Architecture Topics\n"
        b"This course covers Redis Streams, the Transactional Outbox Pattern, OpenFGA Zanzibar "
        b"authorization, Qdrant Hybrid Search (Dense + BM25), Neo4j GraphRAG, and Corrective RAG (CRAG).\n\n"
        b"## Office Hours & Grading Overview\n"
        b"Office hours are held every Wednesday at 3:00 PM in Room 402. "
        b"The final grade consists of 40% Distributed Labs, 30% Midterm Exam, and 30% TeamVault Project.\n"
    )

    private_bytes = (
        b"# Prof. Rao Private Grading Rubric & Escalation Matrix\n\n"
        b"## Confidential Rubric Weights & Bonus Criteria\n"
        b"Zero-Leakage PEP verification awards 25 bonus points. Transactional Outbox recovery awards 15 points.\n\n"
        b"## Direct Escalation Contact & Waiver Code\n"
        b"For emergency lab deadline extensions, use waiver code DIST-2026-WAIVER and contact "
        b"Prof. Alice Rao directly at extension 8842 or emergency-cs301@college.edu.\n"
    )

    ai_lab_bytes = (
        b"# Hybrid CRAG & Semantic Caching Benchmarks (AI-402 Systems Lab)\n\n"
        b"## Key Innovation: Two-Tier Vector Caching & Quantization\n"
        b"Our lab reduced p95 RAG query latency from 920ms to 185ms by pairing Redis semantic query caching "
        b"with Qdrant binary quantization and bge-reranker-v2-m3 cross-encoder pruning.\n\n"
        b"## Production Takeaways for Other Teams\n"
        b"Always apply OpenFGA Policy Enforcement checks BEFORE cache hits are served to prevent "
        b"cross-tenant data leaks across shared cache keys.\n"
    )

    docs_to_seed = [
        (team["id"], "CS301_Public_Syllabus.md", "CS-301 Public Syllabus", "public", False, public_bytes),
        (
            team["id"],
            "Prof_Rao_Private_Grading_Rubric.md",
            "Prof. Rao Private Grading Rubric",
            "private",
            True,
            private_bytes,
        ),
        (
            lab_team["id"],
            "Hybrid_CRAG_Caching_Benchmarks.md",
            "Hybrid CRAG Caching Benchmarks",
            "public",
            False,
            ai_lab_bytes,
        ),
    ]

    seeded_doc_ids: dict[str, UUID] = {}
    for target_tid, fname, title, vis, disc, data in docs_to_seed:
        doc_id = uuid4()
        seeded_doc_ids[fname] = doc_id
        sha = hashlib.sha256(data).hexdigest()
        fkey = f"{target_tid}/{doc_id}/{fname}"
        await minio.upload_bytes(file_key=fkey, data=data, content_type="text/markdown")
        await pg.create_document_with_outbox(
            doc_id=doc_id,
            team_id=target_tid,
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

    # Seed cross-team Innovation Feed posts
    p1 = await pg.create_feed_post(
        team_id=lab_team["id"],
        author_id=alice["id"],
        source_doc_id=seeded_doc_ids["Hybrid_CRAG_Caching_Benchmarks.md"],
        title="Cut CRAG p95 latency 5x with PEP-safe Semantic Caching",
        summary=(
            "AI-402 Systems Lab benchmarked Redis semantic caching + Qdrant binary quantization + "
            "bge-reranker-v2-m3, cutting p95 query latency from 920ms to 185ms without leaking "
            "OpenFGA-restricted chunks. Adopt this doc into your team's Vector DB!"
        ),
        tags=["CRAG", "Caching", "Qdrant"],
        scope="cross_team",
    )
    await pg.toggle_feed_like(post_id=p1["id"], user_id=alice["id"])
    await pg.create_feed_comment(
        post_id=p1["id"],
        author_id=bob["id"],
        body="Awesome benchmark! Saving this into CS-301's Vector DB so we can query the quantization params.",
    )

    p2 = await pg.create_feed_post(
        team_id=team["id"],
        author_id=alice["id"],
        source_doc_id=seeded_doc_ids["CS301_Public_Syllabus.md"],
        title="CS-301 Reference Blueprint: Outbox + OpenFGA + GraphRAG",
        summary=(
            "Published our updated Distributed Systems syllabus covering Transactional Outbox "
            "recovery, Zanzibar ReBAC expiring viewer grants, and edge-filtered Neo4j GraphRAG."
        ),
        tags=["Distributed Systems", "OpenFGA", "GraphRAG"],
        scope="cross_team",
    )
    await pg.toggle_feed_like(post_id=p2["id"], user_id=bob["id"])
    await pg.create_feed_comment(
        post_id=p2["id"],
        author_id=alice["id"],
        body="Feel free to reuse the architecture checklist across other lab teams.",
    )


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
