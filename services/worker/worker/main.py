"""Placeholder entrypoint for Phase 1 monorepo scaffolding."""

import logging

from worker.config import get_worker_settings

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("teamrag.worker")


def main() -> None:
    """Log worker configuration readiness; full consumer loop is added in Phase 2/3."""
    settings = get_worker_settings()
    logger.info(
        "Team-RAG worker initialized (env=%s, stream=%s, qdrant_collection=%s)",
        settings.environment,
        settings.redis_stream_key,
        settings.qdrant_collection,
    )


if __name__ == "__main__":
    main()
