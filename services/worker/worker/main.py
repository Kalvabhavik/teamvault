"""Main entrypoint running the Transactional Outbox Relay and Ingestion Worker."""

from __future__ import annotations

import asyncio
import logging
import signal

from worker.config import get_worker_settings
from worker.outbox_relay import OutboxRelay
from worker.stores import (
    WorkerMinIOStore,
    WorkerNeo4jStore,
    WorkerOpenFGAStore,
    WorkerPostgresStore,
    WorkerQdrantStore,
    WorkerRedisStore,
)
from worker.tasks.ingest_document import IngestionWorker

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger("teamvault.worker")


async def run_worker() -> None:
    """Initialize all worker stores and run OutboxRelay + IngestionWorker concurrently."""
    settings = get_worker_settings()
    postgres = WorkerPostgresStore(settings.database_url)
    minio = WorkerMinIOStore(settings)
    qdrant = WorkerQdrantStore(settings)
    neo4j = WorkerNeo4jStore(settings)
    openfga = WorkerOpenFGAStore(settings)
    redis = WorkerRedisStore(settings)

    await postgres.open()
    await qdrant.open()
    await neo4j.open()
    await openfga.open()
    await redis.open()

    stop_event = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop_event.set)
        except NotImplementedError:
            pass

    relay = OutboxRelay(
        postgres=postgres,
        redis=redis,
        batch_size=settings.outbox_batch_size,
        poll_interval_seconds=settings.outbox_poll_interval_seconds,
    )
    ingestor = IngestionWorker(
        settings=settings,
        postgres=postgres,
        minio=minio,
        qdrant=qdrant,
        neo4j=neo4j,
        openfga=openfga,
        redis=redis,
    )

    logger.info(
        "TeamVault worker running (env=%s, stream=%s, dlq=%s)",
        settings.environment,
        settings.redis_stream_key,
        settings.redis_dlq_key,
    )
    try:
        await asyncio.gather(
            relay.run_forever(stop_event),
            ingestor.run_forever(stop_event),
        )
    finally:
        await redis.close()
        await openfga.close()
        await neo4j.close()
        await qdrant.close()
        await postgres.close()


def main() -> None:
    asyncio.run(run_worker())


if __name__ == "__main__":
    main()
