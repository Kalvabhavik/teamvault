"""Phase 6 Transactional Outbox, Idempotency & Dead-Letter Queue (DLQ) Tests.

Verifies against the real `services/worker` implementation:
  1. SQL schema parity for `outbox_events` & `documents` atomicity constraints
  2. Outbox relay dispatch to Redis Streams + resilience when Redis transiently fails
  3. Idempotent worker execution (re-delivery produces deterministic Qdrant/Neo4j state)
  4. Exponential backoff retries + DLQ poison-pill isolation (failed doc does not block queue)
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from uuid import uuid4

import pytest

from tests._harness import WORKER_DIR, _load_module

REPO_ROOT = Path(__file__).resolve().parent.parent.parent


def test_outbox_sql_schema_has_atomicity_and_idempotency_guarantees() -> None:
    """Verify 001_init.sql defines idempotency_key, status enum, and partial pending index."""
    sql = (REPO_ROOT / "infra/postgres/migrations/001_init.sql").read_text(encoding="utf-8")
    assert "CREATE TABLE IF NOT EXISTS outbox_events" in sql
    assert re.search(r"idempotency_key\s+TEXT\s+NOT NULL\s+UNIQUE", sql, re.IGNORECASE)
    assert "CHECK (status IN ('PENDING', 'DISPATCHED', 'FAILED'))" in sql
    assert "retry_count INTEGER NOT NULL DEFAULT 0" in sql
    assert "idx_outbox_events_pending" in sql
    assert "WHERE processed_at IS NULL" in sql


def _build_worker_stack(*, max_retries: int = 3, fail_xadd: bool = False):
    worker_fakes = _load_module("teamvault_worker_fakes", WORKER_DIR / "tests" / "fakes.py")
    from worker.config import WorkerSettings  # type: ignore
    from worker.outbox_relay import OutboxRelay  # type: ignore
    from worker.tasks.ingest_document import IngestionWorker  # type: ignore

    settings = WorkerSettings(
        environment="test",
        max_retries=max_retries,
        retry_base_delay_seconds=0.25,
    )
    pg = worker_fakes.FakeWorkerPostgres()
    minio = worker_fakes.FakeWorkerMinIO()
    qdrant = worker_fakes.FakeWorkerQdrant()
    neo4j = worker_fakes.FakeWorkerNeo4j()
    openfga = worker_fakes.FakeWorkerOpenFGA()
    redis = worker_fakes.FakeWorkerRedis(fail_xadd=fail_xadd)
    sleeps: list[float] = []

    async def fake_sleep(delay: float) -> None:
        sleeps.append(delay)

    relay = OutboxRelay(postgres=pg, redis=redis, batch_size=20)
    worker = IngestionWorker(
        settings=settings,
        postgres=pg,
        minio=minio,
        qdrant=qdrant,
        neo4j=neo4j,
        openfga=openfga,
        redis=redis,
        sleep_fn=fake_sleep,
    )
    return worker, relay, pg, minio, qdrant, neo4j, openfga, redis, sleeps


@pytest.mark.asyncio
async def test_outbox_relay_dispatches_and_recovers_from_redis_outage() -> None:
    """Pending outbox events stay pending on Redis error and dispatch cleanly once recovered."""
    _worker, relay, pg, _minio, _qdrant, _neo4j, _openfga, redis, _sleeps = _build_worker_stack(
        fail_xadd=True
    )
    doc_id = uuid4()
    pg.add_pending_event(
        doc_id=doc_id,
        payload={"doc_id": str(doc_id), "file_key": f"team/{doc_id}/doc.md"},
        idempotency_key=f"ingest:{doc_id}:sha1",
    )

    # 1. Transient Redis outage leaves row PENDING with retry_count incremented
    dispatched_1 = await relay.relay_once()
    assert dispatched_1 == 0
    assert pg.outbox[0]["status"] == "PENDING"
    assert pg.outbox[0]["processed_at"] is None
    assert pg.outbox[0]["retry_count"] == 1
    assert "Redis unavailable" in (pg.outbox[0]["last_error"] or "")

    # 2. Redis recovers -> relays once and marks DISPATCHED
    redis.fail_xadd = False
    dispatched_2 = await relay.relay_once()
    assert dispatched_2 == 1
    assert pg.outbox[0]["status"] == "DISPATCHED"
    assert pg.outbox[0]["processed_at"] is not None
    assert len(redis.stream) == 1
    assert redis.stream[0][1]["idempotency_key"] == f"ingest:{doc_id}:sha1"

    # 3. Re-running relay is a no-op
    assert await relay.relay_once() == 0


@pytest.mark.asyncio
async def test_worker_ingestion_is_idempotent_on_duplicate_delivery() -> None:
    """Re-running ingestion for the same doc_id & idempotency_key leaves deterministic state."""
    worker, relay, pg, minio, qdrant, neo4j, openfga, redis, _sleeps = _build_worker_stack()
    doc_id = uuid4()
    team_id = uuid4()
    owner_id = uuid4()
    file_key = f"{team_id}/{doc_id}/architecture.md"

    pg.documents[doc_id] = {
        "id": doc_id,
        "team_id": team_id,
        "owner_id": owner_id,
        "title": "Architecture Spec",
        "filename": "architecture.md",
        "visibility": "private",
        "discoverable": True,
        "status": "PENDING",
        "chunk_count": 0,
        "page_count": None,
    }
    minio.objects[file_key] = (
        b"# Outbox\nPostgres commits documents and outbox_events atomically.\n"
        b"PrimaryAPI writes to MinIO before database commit."
    )
    payload = {
        "doc_id": str(doc_id),
        "team_id": str(team_id),
        "owner_id": str(owner_id),
        "title": "Architecture Spec",
        "filename": "architecture.md",
        "content_type": "text/markdown",
        "file_key": file_key,
        "visibility": "private",
        "discoverable": True,
    }
    pg.add_pending_event(doc_id=doc_id, payload=payload, idempotency_key=f"ingest:{doc_id}:dup")

    assert await relay.relay_once() == 1
    assert await worker.consume_once() == 1

    chunk_count = pg.documents[doc_id]["chunk_count"]
    assert pg.documents[doc_id]["status"] == "READY"
    assert chunk_count >= 1
    assert len(qdrant.points) == chunk_count
    assert len(neo4j.graphs) == 1
    assert (f"user:{owner_id}", "owner", f"document:{doc_id}") in openfga.tuples

    # Simulate duplicate delivery from Redis Stream / at-least-once replay
    dup_res = await worker.process_payload(payload)
    assert dup_res["skipped_duplicate"] is True
    assert len(qdrant.points) == chunk_count
    assert len(neo4j.graphs) == 1
    assert [n["status"] for n in redis.notifications] == ["INDEXING", "READY"]


@pytest.mark.asyncio
async def test_poison_pill_moves_to_dlq_without_blocking_healthy_documents() -> None:
    """Corrupted poison-pill fails after 3 attempts -> DLQ + FAILED; healthy doc reaches READY."""
    worker, relay, pg, minio, qdrant, _neo4j, _openfga, redis, sleeps = _build_worker_stack(
        max_retries=3
    )
    team_id = uuid4()
    owner_id = uuid4()

    poison_id = uuid4()
    poison_key = f"{team_id}/{poison_id}/corrupted.pdf"
    pg.documents[poison_id] = {
        "id": poison_id,
        "team_id": team_id,
        "owner_id": owner_id,
        "title": "Corrupted PDF",
        "filename": "corrupted.pdf",
        "visibility": "private",
        "discoverable": False,
        "status": "PENDING",
        "chunk_count": 0,
    }
    minio.objects[poison_key] = b"NOT_A_VALID_PDF_BINARY_PAYLOAD"
    poison_payload = {
        "doc_id": str(poison_id),
        "team_id": str(team_id),
        "owner_id": str(owner_id),
        "title": "Corrupted PDF",
        "filename": "corrupted.pdf",
        "content_type": "application/pdf",
        "file_key": poison_key,
        "visibility": "private",
        "discoverable": False,
    }

    healthy_id = uuid4()
    healthy_key = f"{team_id}/{healthy_id}/healthy.txt"
    pg.documents[healthy_id] = {
        "id": healthy_id,
        "team_id": team_id,
        "owner_id": owner_id,
        "title": "Healthy Runbook",
        "filename": "healthy.txt",
        "visibility": "public",
        "discoverable": False,
        "status": "PENDING",
        "chunk_count": 0,
    }
    minio.objects[healthy_key] = b"Healthy SRE document with failover RTO 15 minutes."
    healthy_payload = {
        "doc_id": str(healthy_id),
        "team_id": str(team_id),
        "owner_id": str(owner_id),
        "title": "Healthy Runbook",
        "filename": "healthy.txt",
        "content_type": "text/plain",
        "file_key": healthy_key,
        "visibility": "public",
        "discoverable": False,
    }

    pg.add_pending_event(
        doc_id=poison_id, payload=poison_payload, idempotency_key=f"ingest:{poison_id}:p"
    )
    pg.add_pending_event(
        doc_id=healthy_id, payload=healthy_payload, idempotency_key=f"ingest:{healthy_id}:h"
    )

    assert await relay.relay_once() == 2
    processed = await worker.consume_once()
    assert processed == 2

    # Poison pill: exponential backoff [0.25, 0.5], DLQ isolated, status FAILED
    assert sleeps == [0.25, 0.5]
    assert pg.documents[poison_id]["status"] == "FAILED"
    assert pg.documents[poison_id]["error_message"]
    assert len(redis.dlq) == 1
    assert json.loads(json.dumps(redis.dlq[0]))["payload"]["doc_id"] == str(poison_id)

    # Healthy doc in the same batch succeeded without being blocked!
    assert pg.documents[healthy_id]["status"] == "READY"
    assert pg.documents[healthy_id]["chunk_count"] >= 1
    assert any(pt["payload"]["doc_id"] == str(healthy_id) for pt in qdrant.points.values())
    assert len(redis.acked) == 2
