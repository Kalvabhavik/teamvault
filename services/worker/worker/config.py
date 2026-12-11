"""Worker configuration loaded from environment / .env."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class WorkerSettings(BaseSettings):
    """Runtime configuration for the ingestion worker & outbox relay."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    environment: str = "development"
    log_level: str = "INFO"

    database_url: str = "postgresql://teamvault:teamvault_dev_pass@localhost:5432/teamvault"
    redis_url: str = "redis://localhost:6379/0"
    redis_stream_key: str = "teamvault:ingestion:stream"
    redis_consumer_group: str = "teamvault-workers"
    redis_dlq_key: str = "teamvault:ingestion:dlq"

    minio_endpoint: str = "http://localhost:9000"
    minio_root_user: str = "minioadmin"
    minio_root_password: str = "minioadmin_dev_pass"
    minio_bucket: str = "teamvault-docs"
    minio_region: str = "us-east-1"
    minio_use_ssl: bool = False

    qdrant_url: str = "http://localhost:6333"
    qdrant_api_key: str = ""
    qdrant_collection: str = "document_chunks"
    qdrant_dense_dim: int = 1536

    neo4j_uri: str = "bolt://localhost:7687"
    neo4j_user: str = "neo4j"
    neo4j_password: str = "neo4j_dev_pass"

    openfga_api_url: str = "http://localhost:8080"
    openfga_store_id: str = ""
    openfga_model_id: str = ""
    openfga_store_name: str = "teamvault"

    litellm_model: str = "groq/llama-3.3-70b-versatile"
    litellm_fast_model: str = "groq/llama-3.1-8b-instant"
    embedding_model: str = "text-embedding-3-small"
    groq_api_key: str = ""
    openai_api_key: str = ""
    gemini_api_key: str = ""
    anthropic_api_key: str = ""

    max_retries: int = 3
    retry_base_delay_seconds: float = 1.0
    outbox_poll_interval_seconds: float = 0.5
    outbox_batch_size: int = 20
    chunk_size_chars: int = 600
    chunk_overlap_chars: int = 100


@lru_cache
def get_worker_settings() -> WorkerSettings:
    """Return cached WorkerSettings instance."""
    return WorkerSettings()
