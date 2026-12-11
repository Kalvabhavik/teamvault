#!/usr/bin/env python3
"""Idempotent Neo4j Community schema initializer for TeamVault.

Reads `init_neo4j.cypher` and executes every constraint/index statement
against the configured Neo4j instance.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

CYPHER_FILE = Path(__file__).resolve().parent / "init_neo4j.cypher"


def parse_cypher_statements(cypher_text: str) -> list[str]:
    """Strip line comments and split semicolon-terminated Cypher statements."""
    cleaned_lines: list[str] = []
    for line in cypher_text.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("//"):
            continue
        cleaned_lines.append(line)
    joined = "\n".join(cleaned_lines)
    return [stmt.strip() for stmt in joined.split(";") if stmt.strip()]


def init_neo4j(cypher_path: Path = CYPHER_FILE) -> int:
    """Execute all Cypher schema statements idempotently."""
    try:
        from neo4j import GraphDatabase  # type: ignore
    except ImportError as exc:
        raise RuntimeError(
            "The `neo4j` Python package is not installed. "
            "Install dependencies via `cd services/api && uv sync`."
        ) from exc

    uri = os.getenv("NEO4J_URI", "bolt://localhost:7687")
    user = os.getenv("NEO4J_USER", "neo4j")
    password = os.getenv("NEO4J_PASSWORD", "neo4j_dev_pass")

    statements = parse_cypher_statements(cypher_path.read_text(encoding="utf-8"))
    if not statements:
        print(f"No Cypher statements found in {cypher_path}")
        return 0

    driver = GraphDatabase.driver(uri, auth=(user, password))
    try:
        driver.verify_connectivity()
        with driver.session() as session:
            for idx, stmt in enumerate(statements, start=1):
                session.run(stmt).consume()
                first_line = stmt.splitlines()[0]
                print(f"[ok {idx}/{len(statements)}] {first_line}")
    finally:
        driver.close()

    return len(statements)


def main() -> int:
    try:
        count = init_neo4j()
        print(f"Neo4j schema initialization complete ({count} statements applied).")
        return 0
    except Exception as exc:  # noqa: BLE001
        print(f"Neo4j init error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
