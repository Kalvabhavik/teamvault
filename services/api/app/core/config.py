"""Pydantic Settings configuration loaded from environment / .env."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration for the TeamVault FastAPI service."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    environment: str = "development"
    log_level: str = "INFO"
    api_host: str = "0.0.0.0"
    api_port: int = 8000
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    jwt_secret_key: str = "dev-only-change-me-to-a-32-byte-random-secret"
    jwt_algorithm: str = "HS256"
    jwt_access_token_expire_minutes: int = 1440

    database_url: str = "postgresql://teamvault:teamvault_dev_pass@localhost:5432/teamvault"
    redis_url: str = "redis://localhost:6379/0"
    redis_stream_key: str = "teamvault:ingestion:stream"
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

    langfuse_host: str = "http://localhost:3002"
    langfuse_public_key: str = ""
    langfuse_secret_key: str = ""
    otel_service_name: str = "teamvault-api"
    otel_exporter_otlp_endpoint: str = ""

    litellm_model: str = "groq/llama-3.3-70b-versatile"
    litellm_fast_model: str = "groq/llama-3.1-8b-instant"
    embedding_model: str = "text-embedding-3-small"
    reranker_model: str = "BAAI/bge-reranker-v2-m3"

    groq_api_key: str = ""
    openai_api_key: str = ""
    gemini_api_key: str = ""
    anthropic_api_key: str = ""
    cohere_api_key: str = ""

    # Rate limiting & RAG tuning
    rate_limit_qa_requests: int = 30
    rate_limit_qa_window_seconds: int = 60
    rate_limit_api_requests: int = 120
    rate_limit_api_window_seconds: int = 60
    discovery_score_threshold: float = 0.25
    crag_pass_threshold: float = 0.45
    crag_ambiguous_threshold: float = 0.22
    max_upload_bytes: int = 50 * 1024 * 1024  # 50 MiB


@lru_cache
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()
