#!/usr/bin/env python3
"""Idempotent PostgreSQL migration runner for TeamVault.

Tracks applied SQL migration files in `schema_migrations` using SHA-256
checksums so re-running is safe and schema drift is caught immediately.
"""

from __future__ import annotations

import hashlib
import os
import sys
from pathlib import Path

MIGRATIONS_DIR = Path(__file__).resolve().parent / "migrations"


def get_database_url() -> str:
    """Resolve PostgreSQL connection URL from environment variables."""
    if url := os.getenv("DATABASE_URL"):
        return url
    user = os.getenv("POSTGRES_USER", "teamvault")
    password = os.getenv("POSTGRES_PASSWORD", "teamvault_dev_pass")
    host = os.getenv("POSTGRES_HOST", "localhost")
    port = os.getenv("POSTGRES_PORT", "5432")
    db = os.getenv("POSTGRES_DB", "teamvault")
    return f"postgresql://{user}:{password}@{host}:{port}/{db}"


def connect_postgres(database_url: str):
    """Open a PostgreSQL connection using psycopg (v3) or psycopg2."""
    try:
        import psycopg  # type: ignore

        return psycopg.connect(database_url)
    except ImportError:
        try:
            import psycopg2  # type: ignore

            return psycopg2.connect(database_url)
        except ImportError as exc:
            raise RuntimeError(
                "Neither `psycopg` nor `psycopg2` is installed. "
                "Install dependencies via `cd services/api && uv sync`."
            ) from exc


def apply_migrations(migrations_dir: Path = MIGRATIONS_DIR) -> list[str]:
    """Apply all unapplied .sql files in sorted filename order."""
    sql_files = sorted(migrations_dir.glob("*.sql"))
    if not sql_files:
        print(f"No migration files found in {migrations_dir}")
        return []

    database_url = get_database_url()
    applied_now: list[str] = []

    with connect_postgres(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS schema_migrations (
                    version TEXT PRIMARY KEY,
                    checksum TEXT NOT NULL,
                    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                """
            )
            conn.commit()

            cur.execute("SELECT version, checksum FROM schema_migrations;")
            existing = {row[0]: row[1] for row in cur.fetchall()}

            for sql_file in sql_files:
                version = sql_file.name
                sql_text = sql_file.read_text(encoding="utf-8")
                checksum = hashlib.sha256(sql_text.encode("utf-8")).hexdigest()

                if version in existing:
                    if existing[version] != checksum:
                        raise RuntimeError(
                            f"Migration {version} was modified after being applied "
                            f"(expected checksum {existing[version]}, got {checksum})."
                        )
                    print(f"[skip] {version} already applied")
                    continue

                print(f"[apply] {version} ...")
                cur.execute(sql_text)
                cur.execute(
                    "INSERT INTO schema_migrations (version, checksum) VALUES (%s, %s);",
                    (version, checksum),
                )
                conn.commit()
                applied_now.append(version)
                print(f"[ok]   {version} applied")

    return applied_now


def main() -> int:
    try:
        applied = apply_migrations()
        print(f"PostgreSQL migrations complete ({len(applied)} newly applied).")
        return 0
    except Exception as exc:  # noqa: BLE001
        print(f"Migration error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
