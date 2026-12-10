"""Tests for Transactional Outbox Relay dispatching and transient failure retry."""

from __future__ import annotations

from uuid import uuid4

import pytest

from tests.fakes import FakeWorkerPostgres, FakeWorkerRedis
from worker.outbox_relay import OutboxRelay


@pytest.mark.asyncio
async def test_outbox_relay_dispatches_pending_and_handles_redis_outage() -> None:
    pg = FakeWorkerPostgres()
    redis = FakeWorkerRedis(fail_xadd=True)
    relay = OutboxRelay(postgres=pg, redis=redis, batch_size=10)

    doc_id = uuid4()
    pg.add_pending_event(
        doc_id=doc_id,
        payload={"doc_id": str(doc_id), "file_key": "t/d/a.pdf"},
        idempotency_key=f"ingest:{doc_id}:abc",
    )

    # 1. Redis outage leaves row PENDING with incremented retry_count
    count1 = await relay.relay_once()
    assert count1 == 0
    assert pg.outbox[0]["status"] == "PENDING"
    assert pg.outbox[0]["retry_count"] == 1
    assert "Redis unavailable" in (pg.outbox[0]["last_error"] or "")

    # 2. Redis recovers -> next poll dispatches to stream and marks DISPATCHED
    redis.fail_xadd = False
    count2 = await relay.relay_once()
    assert count2 == 1
    assert pg.outbox[0]["status"] == "DISPATCHED"
    assert pg.outbox[0]["processed_at"] is not None
    assert len(redis.stream) == 1
    assert redis.stream[0][1]["idempotency_key"] == f"ingest:{doc_id}:abc"

    # 3. Subsequent poll is a clean no-op
    count3 = await relay.relay_once()
    assert count3 == 0
