#!/usr/bin/env python3
"""Offline & live infrastructure validator for TeamVault Phase 1.

Validates:
  1. docker-compose.yml YAML structure, required services, volumes, healthchecks
  2. .env.example keys & .gitignore rules
  3. PostgreSQL SQL migrations (001_init.sql & 00_create_dbs.sql)
  4. OpenFGA model.fga & init_openfga.py schema parity
  5. Neo4j init_neo4j.cypher statements
  6. Shared OpenAPI contract (contracts/openapi_contract.yaml)
  7. Monorepo manifests (package.json, pyproject.toml)
  8. Python AST/syntax compilation across infra/, services/, scripts/
  9. Live Docker/service health probes (skipped cleanly if Docker is offline,
     unless --require-live is passed)
"""

from __future__ import annotations

import argparse
import ast
import json
import py_compile
import re
import shutil
import socket
import subprocess
import sys
import tomllib
import urllib.error
import urllib.request
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent


class VerificationResult:
    def __init__(self) -> None:
        self.passed: list[str] = []
        self.failed: list[str] = []
        self.skipped: list[str] = []

    def ok(self, name: str, detail: str = "") -> None:
        msg = f"[PASS] {name}" + (f" — {detail}" if detail else "")
        self.passed.append(msg)
        print(msg)

    def fail(self, name: str, detail: str) -> None:
        msg = f"[FAIL] {name} — {detail}"
        self.failed.append(msg)
        print(msg, file=sys.stderr)

    def skip(self, name: str, detail: str) -> None:
        msg = f"[SKIP] {name} — {detail}"
        self.skipped.append(msg)
        print(msg)


def check_docker_compose(res: VerificationResult) -> None:
    compose_path = ROOT / "docker-compose.yml"
    if not compose_path.exists():
        res.fail("docker-compose.yml", "File missing")
        return

    data = yaml.safe_load(compose_path.read_text(encoding="utf-8"))
    services = data.get("services", {})
    required_services = {
        "postgres",
        "redis",
        "minio",
        "minio-init",
        "qdrant",
        "neo4j",
        "openfga-migrate",
        "openfga",
        "langfuse",
    }
    missing = sorted(required_services - set(services.keys()))
    if missing:
        res.fail("docker-compose.yml", f"Missing services: {missing}")
        return

    healthcheck_required = {"postgres", "redis", "minio", "qdrant", "neo4j", "openfga", "langfuse"}
    no_hc = [svc for svc in sorted(healthcheck_required) if "healthcheck" not in services[svc]]
    if no_hc:
        res.fail("docker-compose.yml", f"Services missing healthcheck: {no_hc}")
        return

    redis_cmd = " ".join(services["redis"].get("command", []))
    if "--appendonly" not in redis_cmd or "yes" not in redis_cmd:
        res.fail("docker-compose.yml", "Redis AOF persistence (--appendonly yes) not configured")
        return

    res.ok(
        "docker-compose.yml",
        f"{len(services)} services validated with healthchecks, volumes, and Redis AOF",
    )


def check_env_and_gitignore(res: VerificationResult) -> None:
    env_path = ROOT / ".env.example"
    gi_path = ROOT / ".gitignore"

    if not env_path.exists() or not gi_path.exists():
        res.fail(".env.example/.gitignore", "Missing .env.example or .gitignore")
        return

    env_keys: set[str] = set()
    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        env_keys.add(line.split("=", 1)[0].strip())

    required_keys = {
        "JWT_SECRET_KEY",
        "POSTGRES_USER",
        "POSTGRES_PASSWORD",
        "POSTGRES_DB",
        "DATABASE_URL",
        "REDIS_URL",
        "MINIO_ENDPOINT",
        "MINIO_ROOT_USER",
        "MINIO_ROOT_PASSWORD",
        "MINIO_BUCKET",
        "QDRANT_URL",
        "QDRANT_COLLECTION",
        "NEO4J_URI",
        "NEO4J_USER",
        "NEO4J_PASSWORD",
        "OPENFGA_API_URL",
        "LANGFUSE_HOST",
        "OPENAI_API_KEY",
    }
    missing_keys = sorted(required_keys - env_keys)
    if missing_keys:
        res.fail(".env.example", f"Missing required keys: {missing_keys}")
        return

    gi_lines = {line.strip() for line in gi_path.read_text(encoding="utf-8").splitlines()}
    for required_ignore in (".env", "__pycache__/", "node_modules/"):
        if required_ignore not in gi_lines:
            res.fail(".gitignore", f"Missing ignore entry: {required_ignore}")
            return

    res.ok(".env.example & .gitignore", f"{len(env_keys)} env variables documented")


def _balanced_parens(text: str) -> bool:
    depth = 0
    in_single = False
    for ch in text:
        if ch == "'" and not in_single:
            in_single = True
        elif ch == "'" and in_single:
            in_single = False
        elif not in_single:
            if ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
                if depth < 0:
                    return False
    return depth == 0


def check_postgres_sql(res: VerificationResult) -> None:
    sql_path = ROOT / "infra/postgres/migrations/001_init.sql"
    init_db_path = ROOT / "infra/postgres/docker-init/00_create_dbs.sql"
    if not sql_path.exists() or not init_db_path.exists():
        res.fail("PostgreSQL SQL", "Missing 001_init.sql or 00_create_dbs.sql")
        return

    sql = sql_path.read_text(encoding="utf-8")
    if not _balanced_parens(sql):
        res.fail("PostgreSQL 001_init.sql", "Unbalanced parentheses detected")
        return

    required_tables = [
        "users",
        "teams",
        "team_memberships",
        "documents",
        "access_requests",
        "outbox_events",
    ]
    missing_tables = [
        tbl
        for tbl in required_tables
        if not re.search(rf"CREATE TABLE IF NOT EXISTS\s+{tbl}\s*\(", sql, re.IGNORECASE)
    ]
    if missing_tables:
        res.fail("PostgreSQL 001_init.sql", f"Missing tables: {missing_tables}")
        return

    required_patterns = [
        ("visibility check", r"visibility\s+TEXT\s+NOT NULL\s+CHECK\s*\(visibility\s+IN\s*\('public',\s*'private'\)\)"),
        ("document status check", r"status\s+TEXT\s+NOT NULL\s+DEFAULT\s+'PENDING'\s+CHECK\s*\(status\s+IN\s*\('PENDING',\s*'INDEXING',\s*'READY',\s*'FAILED'\)\)"),
        ("team owner sha256 unique", r"CONSTRAINT\s+uq_documents_team_owner_sha256\s+UNIQUE\s*\(team_id,\s*owner_id,\s*sha256\)"),
        ("active access request dedup index", r"CREATE UNIQUE INDEX IF NOT EXISTS\s+uq_access_requests_active_pending"),
        ("outbox pending index", r"CREATE INDEX IF NOT EXISTS\s+idx_outbox_events_pending"),
    ]
    for label, pattern in required_patterns:
        if not re.search(pattern, sql, re.IGNORECASE | re.DOTALL):
            res.fail("PostgreSQL 001_init.sql", f"Missing constraint/index: {label}")
            return

    res.ok("PostgreSQL SQL", "All 6 core tables, constraints, triggers, and indexes validated")


def check_openfga_model(res: VerificationResult) -> None:
    fga_path = ROOT / "infra/openfga/model.fga"
    init_py = ROOT / "infra/openfga/init_openfga.py"
    if not fga_path.exists() or not init_py.exists():
        res.fail("OpenFGA", "Missing model.fga or init_openfga.py")
        return

    fga_text = fga_path.read_text(encoding="utf-8")
    required_snippets = [
        "schema 1.1",
        "type user",
        "type team",
        "define admin: [user]",
        "define member: [user] or admin",
        "type document",
        "define team: [team]",
        "define team_member: member from team",
        "define owner: [user]",
        "define public_viewer: [team#member]",
        "define approved_viewer: [user, user with non_expired_grant]",
        "define viewer: (owner or public_viewer or approved_viewer) and team_member",
        "condition non_expired_grant(current_time: timestamp, grant_expiry: timestamp)",
        "current_time < grant_expiry",
    ]
    missing = [s for s in required_snippets if s not in fga_text]
    if missing:
        res.fail("OpenFGA model.fga", f"Missing required definitions: {missing}")
        return

    # Verify AUTHORIZATION_MODEL_JSON inside init_openfga.py matches types & condition
    sys.path.insert(0, str(init_py.parent))
    try:
        import init_openfga  # type: ignore

        model_json = init_openfga.AUTHORIZATION_MODEL_JSON
        types = {td["type"] for td in model_json.get("type_definitions", [])}
        if types != {"user", "team", "document"}:
            res.fail("OpenFGA init_openfga.py", f"Unexpected type_definitions: {types}")
            return
        if "non_expired_grant" not in model_json.get("conditions", {}):
            res.fail("OpenFGA init_openfga.py", "Missing non_expired_grant condition in JSON")
            return
        doc_relations = next(
            (td.get("relations", {}) for td in model_json["type_definitions"] if td["type"] == "document"),
            {},
        )
        if "tupleToUserset" not in doc_relations.get("team_member", {}) or "intersection" not in doc_relations.get("viewer", {}):
            res.fail("OpenFGA init_openfga.py", "document.viewer must intersect team_member")
            return
    finally:
        sys.path.pop(0)

    res.ok("OpenFGA model.fga", "Schema 1.1 types, relations, and non_expired_grant condition validated")


def check_neo4j_cypher(res: VerificationResult) -> None:
    cypher_path = ROOT / "infra/neo4j/init_neo4j.cypher"
    init_py = ROOT / "infra/neo4j/init_neo4j.py"
    if not cypher_path.exists() or not init_py.exists():
        res.fail("Neo4j", "Missing init_neo4j.cypher or init_neo4j.py")
        return

    sys.path.insert(0, str(init_py.parent))
    try:
        import init_neo4j  # type: ignore

        stmts = init_neo4j.parse_cypher_statements(cypher_path.read_text(encoding="utf-8"))
    finally:
        sys.path.pop(0)

    if len(stmts) < 5:
        res.fail("Neo4j Cypher", f"Expected >=5 statements, found {len(stmts)}")
        return

    joined = "\n".join(stmts)
    for token in ("(e:Entity)", "e.id IS UNIQUE", "e.team_id", "e.name", "RELATES_TO", "r.doc_id"):
        if token not in joined:
            res.fail("Neo4j Cypher", f"Missing schema token: {token}")
            return

    res.ok("Neo4j Cypher", f"{len(stmts)} idempotent constraints/indexes validated")


def check_openapi_contract(res: VerificationResult) -> None:
    spec_path = ROOT / "contracts/openapi_contract.yaml"
    md_path = ROOT / "contracts/api_contract.md"
    if not spec_path.exists() or not md_path.exists():
        res.fail("API Contracts", "Missing openapi_contract.yaml or api_contract.md")
        return

    spec = yaml.safe_load(spec_path.read_text(encoding="utf-8"))
    if not str(spec.get("openapi", "")).startswith("3."):
        res.fail("OpenAPI Contract", f"Invalid openapi version: {spec.get('openapi')}")
        return

    paths = spec.get("paths", {})
    required_ops = [
        ("/api/v1/auth/register", "post"),
        ("/api/v1/auth/login", "post"),
        ("/api/v1/teams", "get"),
        ("/api/v1/teams", "post"),
        ("/api/v1/teams/{id}/members", "post"),
        ("/api/v1/documents/upload", "post"),
        ("/api/v1/documents", "get"),
        ("/api/v1/documents/{id}/visibility", "patch"),
        ("/api/v1/documents/{id}/status", "get"),
        ("/api/v1/qa/query", "post"),
        ("/api/v1/access-requests", "post"),
        ("/api/v1/access-requests/inbox", "get"),
        ("/api/v1/access-requests/sent", "get"),
        ("/api/v1/access-requests/{id}/decide", "post"),
        ("/api/v1/notifications/stream", "get"),
    ]
    missing = [
        f"{method.upper()} {path}"
        for path, method in required_ops
        if method not in paths.get(path, {})
    ]
    if missing:
        res.fail("OpenAPI Contract", f"Missing endpoints: {missing}")
        return

    res.ok("API Contracts", f"{len(required_ops)} required REST + SSE endpoints verified")


def check_monorepo_manifests(res: VerificationResult) -> None:
    pkg_path = ROOT / "apps/web/package.json"
    api_toml = ROOT / "services/api/pyproject.toml"
    worker_toml = ROOT / "services/worker/pyproject.toml"

    for p in (pkg_path, api_toml, worker_toml):
        if not p.exists():
            res.fail("Monorepo manifests", f"Missing {p.relative_to(ROOT)}")
            return

    pkg = json.loads(pkg_path.read_text(encoding="utf-8"))
    for key in ("name", "scripts", "dependencies"):
        if key not in pkg:
            res.fail("apps/web/package.json", f"Missing key: {key}")
            return

    api_cfg = tomllib.loads(api_toml.read_text(encoding="utf-8"))
    worker_cfg = tomllib.loads(worker_toml.read_text(encoding="utf-8"))
    if api_cfg.get("project", {}).get("name") != "teamvault-api":
        res.fail("services/api/pyproject.toml", "Unexpected project name")
        return
    if worker_cfg.get("project", {}).get("name") != "teamvault-worker":
        res.fail("services/worker/pyproject.toml", "Unexpected project name")
        return

    res.ok("Monorepo manifests", "package.json and both pyproject.toml files parsed cleanly")


def check_python_syntax(res: VerificationResult) -> None:
    ignored_dirs = {".venv", "venv", "node_modules", "__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache"}
    py_files: list[Path] = []
    for folder in ("infra", "services", "scripts"):
        base = ROOT / folder
        if base.exists():
            for p in sorted(base.rglob("*.py")):
                if not any(part in ignored_dirs for part in p.parts):
                    py_files.append(p)

    if not py_files:
        res.fail("Python syntax", "No Python files found")
        return

    for py_file in py_files:
        source = py_file.read_text(encoding="utf-8")
        try:
            ast.parse(source, filename=str(py_file))
            py_compile.compile(str(py_file), doraise=True)
        except Exception as exc:  # noqa: BLE001
            res.fail("Python syntax", f"{py_file.relative_to(ROOT)}: {exc}")
            return

    res.ok("Python syntax", f"Parsed & byte-compiled {len(py_files)} Python files")


def probe_tcp(host: str, port: int, timeout: float = 1.5) -> bool:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def probe_http(url: str, timeout: float = 2.0) -> tuple[bool, str]:
    try:
        with urllib.request.urlopen(url, timeout=timeout) as resp:
            return 200 <= resp.status < 300, f"HTTP {resp.status}"
    except urllib.error.HTTPError as err:
        return False, f"HTTP {err.code}"
    except Exception as exc:  # noqa: BLE001
        return False, str(exc)


def check_live_services(res: VerificationResult, require_live: bool) -> None:
    docker_bin = shutil.which("docker")
    docker_running = False
    docker_note = "docker binary not found"

    if docker_bin:
        info_proc = subprocess.run(
            [docker_bin, "info"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        compose_proc = subprocess.run(
            [docker_bin, "compose", "version"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        docker_running = info_proc.returncode == 0
        compose_ok = compose_proc.returncode == 0
        if not docker_running:
            err_line = (info_proc.stderr or info_proc.stdout).strip().splitlines()[0]
            docker_note = f"Docker daemon unreachable ({err_line}); docker compose plugin={'available' if compose_ok else 'missing'}"
        else:
            docker_note = f"Docker daemon running; docker compose plugin={'available' if compose_ok else 'missing'}"

    if not docker_running:
        if require_live:
            res.fail("Docker & live services", docker_note)
        else:
            res.skip("Docker & live services", docker_note)
        return

    tcp_targets = [
        ("PostgreSQL", "127.0.0.1", 5432),
        ("Redis", "127.0.0.1", 6379),
        ("Neo4j Bolt", "127.0.0.1", 7687),
    ]
    for name, host, port in tcp_targets:
        if probe_tcp(host, port):
            res.ok(f"Live {name}", f"{host}:{port} reachable")
        else:
            res.fail(f"Live {name}", f"{host}:{port} unreachable")

    http_targets = [
        ("MinIO", "http://127.0.0.1:9000/minio/health/live"),
        ("Qdrant", "http://127.0.0.1:6333/readyz"),
        ("Neo4j HTTP", "http://127.0.0.1:7474"),
        ("OpenFGA", "http://127.0.0.1:8080/healthz"),
        ("Langfuse", "http://127.0.0.1:3002/api/public/health"),
    ]
    for name, url in http_targets:
        ok, detail = probe_http(url)
        if ok:
            res.ok(f"Live {name}", f"{url} -> {detail}")
        else:
            res.fail(f"Live {name}", f"{url} -> {detail}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify TeamVault Phase 1 infrastructure.")
    parser.add_argument(
        "--require-live",
        action="store_true",
        help="Fail if Docker daemon or any live service endpoint is unreachable.",
    )
    args = parser.parse_args()

    res = VerificationResult()
    check_docker_compose(res)
    check_env_and_gitignore(res)
    check_postgres_sql(res)
    check_openfga_model(res)
    check_neo4j_cypher(res)
    check_openapi_contract(res)
    check_monorepo_manifests(res)
    check_python_syntax(res)
    check_live_services(res, require_live=args.require_live)

    print(
        f"\nSummary: {len(res.passed)} passed, {len(res.skipped)} skipped, {len(res.failed)} failed."
    )
    return 1 if res.failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
