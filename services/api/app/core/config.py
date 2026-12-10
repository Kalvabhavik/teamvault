"""Pydantic Settings configuration loaded from environment / .env."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime configuration for the Team-RAG FastAPI service."""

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

    database_url: str = "postgresql://teamrag:teamrag_dev_pass@localhost:5432/team_rag"
    redis_url: str = "redis://localhost:6379/0"
    redis_stream_key: str = "teamrag:ingestion:stream"
    redis_dlq_key: str = "teamrag:ingestion:dlq"

    minio_endpoint: str = "http://localhost:9000"
    minio_root_user: str = "minioadmin"
    minio_root_password: str = "minioadmin_dev_pass"
    minio_bucket: str = "team-rag-docs"
    minio_use_ssl: bool = False

    qdrant_url: str = "http://localhost:6333"
    qdrant_collection: str = "document_chunks"
    qdrant_dense_dim: int = 1536

    neo4j_uri: str = "bolt://localhost:7687"
    neo4j_user: str = "neo4j"
    neo4j_password: str = "neo4j_dev_pass"

    openfga_api_url: str = "http://localhost:8080"
    openfga_store_id: str = ""
    openfga_model_id: str = ""

    langfuse_host: str = "http://localhost:3002"
    langfuse_public_key: str = ""
    langfuse_secret_key: str = ""

    litellm_model: str = "gpt-4o-mini"
    litellm_fast_model: str = "gpt-4o-mini"
    embedding_model: str = "text-embedding-3-small"


@lru_cache
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()
