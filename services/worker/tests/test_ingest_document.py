"""Tests for IngestionWorker end-to-end pipeline, idempotency, retries, and DLQ."""

from __future__ import annotations

from uuid import uuid4

import pytest

from tests.fakes import (
    FakeWorkerMinIO,
    FakeWorkerNeo4j,
    FakeWorkerOpenFGA,
    FakeWorkerPostgres,
    FakeWorkerQdrant,
    FakeWorkerRedis,
)
from worker.config import WorkerSettings
from worker.outbox_relay import OutboxRelay
from worker.tasks.ingest_document import IngestionWorker


def _make_worker(
    *, max_retries: int = 3
) -> tuple[
    IngestionWorker,
    OutboxRelay,
    FakeWorkerPostgres,
    FakeWorkerMinIO,
    FakeWorkerQdrant,
    FakeWorkerNeo4j,
    FakeWorkerOpenFGA,
    FakeWorkerRedis,
    list[float],
]:
    settings = WorkerSettings(
        environment="test",
        max_retries=max_retries,
        retry_base_delay_seconds=0.5,
    )
    pg = FakeWorkerPostgres()
    minio = FakeWorkerMinIO()
    qdrant = FakeWorkerQdrant()
    neo4j = FakeWorkerNeo4j()
    openfga = FakeWorkerOpenFGA()
    redis = FakeWorkerRedis()
    sleeps: list[float] = []

    async def fake_sleep(delay: float) -> None:
        sleeps.append(delay)

    relay = OutboxRelay(postgres=pg, redis=redis)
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
async def test_ingest_document_happy_path_and_idempotency() -> None:
    worker, relay, pg, minio, qdrant, neo4j, openfga, redis, _ = _make_worker()
    doc_id = uuid4()
    team_id = uuid4()
    owner_id = uuid4()
    file_key = f"{team_id}/{doc_id}/runbook.md"

    pg.documents[doc_id] = {
        "id": doc_id,
        "team_id": team_id,
        "owner_id": owner_id,
        "title": "SRE Runbook",
        "filename": "runbook.md",
        "visibility": "public",
        "discoverable": False,
        "status": "PENDING",
        "chunk_count": 0,
        "page_count": None,
    }
    minio.objects[file_key] = (
        b"# Failover\nPrimaryPostgres replicates to StandbyPostgres with 15 minute RTO."
    )
    payload = {
        "doc_id": str(doc_id),
        "team_id": str(team_id),
        "owner_id": str(owner_id),
        "title": "SRE Runbook",
        "filename": "runbook.md",
        "content_type": "text/markdown",
        "file_key": file_key,
        "visibility": "public",
        "discoverable": False,
    }
    pg.add_pending_event(doc_id=doc_id, payload=payload, idempotency_key=f"ingest:{doc_id}:1")

    assert await relay.relay_once() == 1
    assert await worker.consume_once() == 1

    doc = pg.documents[doc_id]
    assert doc["status"] == "READY"
    assert doc["chunk_count"] >= 1
    assert len(qdrant.points) == doc["chunk_count"]
    assert len(neo4j.graphs) == 1
    assert neo4j.graphs[0]["visibility"] == "public"
    assert (f"team:{team_id}#member", "public_viewer", f"document:{doc_id}") in openfga.tuples
    assert [n["status"] for n in redis.notifications] == ["INDEXING", "READY"]
    assert len(redis.acked) == 1

    # Re-running the same payload is idempotent and does not duplicate points/notifications
    second = await worker.process_payload(payload)
    assert second["skipped_duplicate"] is True
    assert len(qdrant.points) == doc["chunk_count"]
    assert len(redis.notifications) == 2


@pytest.mark.asyncio
async def test_poison_pill_document_retries_with_backoff_and_routes_to_dlq() -> None:
    worker, _relay, pg, minio, _qdrant, _neo4j, _openfga, redis, sleeps = _make_worker(
        max_retries=3
    )
    doc_id = uuid4()
    team_id = uuid4()
    owner_id = uuid4()
    file_key = f"{team_id}/{doc_id}/corrupt.pdf"

    pg.documents[doc_id] = {
        "id": doc_id,
        "team_id": team_id,
        "owner_id": owner_id,
        "title": "Corrupt PDF",
        "filename": "corrupt.pdf",
        "visibility": "private",
        "discoverable": False,
        "status": "PENDING",
        "chunk_count": 0,
    }
    minio.objects[file_key] = b"CORRUPTED_BINARY_NOT_A_PDF"
    payload = {
        "doc_id": str(doc_id),
        "team_id": str(team_id),
        "owner_id": str(owner_id),
        "title": "Corrupt PDF",
        "filename": "corrupt.pdf",
        "content_type": "application/pdf",
        "file_key": file_key,
        "visibility": "private",
        "discoverable": False,
    }

    res = await worker.process_with_retries(payload)
    assert res["status"] == "FAILED"
    assert res["dlq"] is True
    assert sleeps == [0.5, 1.0]  # exponential backoff across 3 attempts
    assert pg.documents[doc_id]["status"] == "FAILED"
    assert pg.documents[doc_id]["error_message"] is not None
    assert len(redis.dlq) == 1
    assert redis.notifications[-1]["status"] == "FAILED"
