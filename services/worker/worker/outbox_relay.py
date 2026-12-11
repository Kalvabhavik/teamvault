"""Transactional Outbox Relay polling Postgres `outbox_events` -> Redis Streams."""

from __future__ import annotations

import asyncio
import logging

from worker.stores import WorkerPostgresProtocol, WorkerRedisProtocol

logger = logging.getLogger("teamvault.outbox_relay")


class OutboxRelay:
    """Relays pending transactional outbox events safely using FOR UPDATE SKIP LOCKED."""

    def __init__(
        self,
        *,
        postgres: WorkerPostgresProtocol,
        redis: WorkerRedisProtocol,
        batch_size: int = 20,
        poll_interval_seconds: float = 0.5,
    ) -> None:
        self._postgres = postgres
        self._redis = redis
        self._batch_size = batch_size
        self._poll_interval = poll_interval_seconds

    async def relay_once(self) -> int:
        """Poll and dispatch a single batch of pending outbox events."""
        return await self._postgres.fetch_and_dispatch_outbox(
            batch_size=self._batch_size,
            publish_fn=self._redis.xadd_ingestion_event,
        )

    async def run_forever(self, stop_event: asyncio.Event) -> None:
        """Continuously relay pending outbox events until `stop_event` is set."""
        logger.info("OutboxRelay started (batch_size=%d)", self._batch_size)
        while not stop_event.is_set():
            try:
                count = await self.relay_once()
                if count > 0:
                    logger.info("Relayed %d outbox event(s) to Redis Stream", count)
                    continue
            except Exception:
                logger.exception("OutboxRelay tick failed")
            try:
                await asyncio.wait_for(stop_event.wait(), timeout=self._poll_interval)
            except TimeoutError:
                pass
        logger.info("OutboxRelay stopped")
