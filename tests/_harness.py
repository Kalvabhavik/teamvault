"""Stage 2 test harness bridging Phase 6 tests to `services/api` and `services/worker`.

Supports two execution modes:
1. Live HTTP mode when ``TEAMVAULT_API_URL`` is set.
2. In-process ASGI mode against the real `services/api/app/main.py:create_app`
   using `services/api/tests/fakes.py` stores, `services/worker` ingestion
   pipeline (`parse_document_bytes`, `build_contextual_chunks`, `extract_graph_triples`),
   a `PromptSpy` LiteLLM interceptor, and deterministic clock advancement for TTL tests.
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import sys
from datetime import timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Any
from uuid import UUID

from tests.conftest import PromptSpy, collect_qa_sse_summary

REPO_ROOT = Path(__file__).resolve().parent.parent
API_DIR = REPO_ROOT / "services" / "api"
WORKER_DIR = REPO_ROOT / "services" / "worker"

for path_str in (str(API_DIR), str(WORKER_DIR)):
    if path_str not in sys.path:
        sys.path.insert(0, path_str)


def _load_module(module_name: str, file_path: Path):
    if module_name in sys.modules:
        return sys.modules[module_name]
    spec = importlib.util.spec_from_file_location(module_name, str(file_path))
    if spec is None or spec.loader is None:
        raise ImportError(f"Cannot load module {module_name} from {file_path}")
    mod = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = mod
    spec.loader.exec_module(mod)
    return mod


def _install_prompt_spy(prompt_spy: PromptSpy) -> None:
    """Intercept LLM calls in synthesizer, crag, and decomposer to audit EVERY prompt."""
    import app.services.crag as crag_mod  # type: ignore
    import app.services.decomposer as decomposer_mod  # type: ignore
    import app.services.synthesizer as synth_mod  # type: ignore

    # Force `_has_llm_key` True in test harness so real LiteLLM prompt formatting runs,
    # while intercepting `litellm.acompletion` locally (zero network calls!).
    synth_mod._has_llm_key = lambda _s: True  # type: ignore[assignment]
    crag_mod._has_llm_key = lambda _s: True  # type: ignore[assignment]
    decomposer_mod._has_llm_key = lambda _s: True  # type: ignore[assignment]

    async def fake_acompletion(*, model: str, messages: list[dict[str, Any]], stream: bool = False, **_kw: Any):
        sys_txt = str(messages[0].get("content", "")) if messages else ""
        if "CRAG" in sys_txt:
            caller = "crag_grader"
        elif "Decompose" in sys_txt:
            caller = "decomposer"
        else:
            caller = "synthesizer"
        prompt_spy.record(caller, messages)

        if caller == "decomposer":
            user_q = str(messages[-1].get("content", ""))
            payload = json.dumps({"sub_queries": [user_q], "entity_terms": user_q.split()[:6]})
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content=payload))]
            )

        if caller == "crag_grader":
            payload = json.dumps({"grade": "CORRECT", "rewritten_query": None})
            return SimpleNamespace(
                choices=[SimpleNamespace(message=SimpleNamespace(content=payload))]
            )

        # Synthesizer: build grounded response ONLY from the authorized messages passed in!
        user_content = str(messages[-1].get("content", ""))
        # Extract excerpt lines from Authorized Context so answers reflect ONLY what reached the LLM
        ctx_section = user_content.split("Authorized Context:\n", 1)[-1]
        lines = [ln.strip() for ln in ctx_section.splitlines() if ln.strip() and not ln.startswith("[")]
        summary_text = " ".join(lines[:4]) if lines else "No authorized context available."
        response_text = f"Grounded answer [1]: {summary_text}"

        if stream:
            async def _stream_gen():
                for word in response_text.split(" "):
                    yield SimpleNamespace(
                        choices=[SimpleNamespace(delta=SimpleNamespace(content=word + " "))]
                    )

            return _stream_gen()

        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=response_text))]
        )

    import litellm  # type: ignore

    litellm.acompletion = fake_acompletion  # type: ignore[assignment]


def require_backend_app(prompt_spy: PromptSpy | None = None):
    """Return an async HTTPX client bound to live URL or in-process FastAPI app."""
    import httpx

    live_url = os.getenv("TEAMVAULT_API_URL")
    if live_url:
        return httpx.AsyncClient(base_url=live_url, timeout=30.0), None

    from app.core.config import Settings  # type: ignore
    from app.core.rate_limit import SlidingWindowRateLimiter  # type: ignore
    from app.core.telemetry import LangfuseTracker  # type: ignore
    from app.dependencies import ServiceContainer  # type: ignore
    from app.main import create_app  # type: ignore

    api_fakes = _load_module("teamvault_api_fakes", API_DIR / "tests" / "fakes.py")

    if prompt_spy is not None:
        _install_prompt_spy(prompt_spy)

    test_settings = Settings(
        environment="test",
        jwt_secret_key="phase6-security-verifier-secret-key-32bytes!",
        qdrant_dense_dim=1536,
        discovery_score_threshold=0.10,
        crag_pass_threshold=0.30,
        crag_ambiguous_threshold=0.15,
        rate_limit_qa_requests=100,
        rate_limit_qa_window_seconds=60,
    )
    redis = api_fakes.FakeRedisStore()
    container = ServiceContainer(
        settings=test_settings,
        postgres=api_fakes.FakePostgresStore(),
        openfga=api_fakes.FakeOpenFGAStore(),
        qdrant=api_fakes.FakeQdrantStore(),
        neo4j=api_fakes.FakeNeo4jStore(),
        minio=api_fakes.FakeMinIOStore(),
        redis=redis,
        rate_limiter=SlidingWindowRateLimiter(backend=redis),
        langfuse=LangfuseTracker(test_settings),
    )

    app = create_app(settings=test_settings, container=container)

    def _advance_hours(hours: int) -> None:
        """Shift grant expiries backward by `hours` to deterministically test TTL expiry."""
        delta = timedelta(hours=hours)
        for key, expiry in list(container.openfga.approved_viewers.items()):
            if expiry is not None:
                container.openfga.approved_viewers[key] = expiry - delta
        for req in container.postgres.access_requests.values():
            if req.get("expires_at") is not None:
                req["expires_at"] = req["expires_at"] - delta
        container.perm_cache._mem_perms.clear()
        container.perm_cache._mem_qa.clear()

    app._test_advance_hours = _advance_hours  # type: ignore[attr-defined]
    app._test_container = container  # type: ignore[attr-defined]

    transport = httpx.ASGITransport(app=app)
    client = httpx.AsyncClient(transport=transport, base_url="http://testserver", timeout=30.0)
    return client, app


class ApiDriver:
    """Typed contract helper wrapping all 15 REST + SSE endpoints."""

    def __init__(self, client: Any, app: Any = None) -> None:
        self.client = client
        self.app = app

    @staticmethod
    def auth_headers(token: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {token}"}

    async def register(self, email: str, password: str, display_name: str) -> dict[str, Any]:
        resp = await self.client.post(
            "/api/v1/auth/register",
            json={"email": email, "password": password, "display_name": display_name},
        )
        assert resp.status_code == 201, f"register failed ({resp.status_code}): {resp.text}"
        return resp.json()

    async def login(self, email: str, password: str) -> dict[str, Any]:
        resp = await self.client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": password},
        )
        assert resp.status_code == 200, f"login failed ({resp.status_code}): {resp.text}"
        return resp.json()

    async def create_team(self, token: str, name: str, slug: str | None = None) -> dict[str, Any]:
        payload: dict[str, Any] = {"name": name}
        if slug:
            payload["slug"] = slug
        resp = await self.client.post(
            "/api/v1/teams",
            headers=self.auth_headers(token),
            json=payload,
        )
        assert resp.status_code == 201, f"create_team failed ({resp.status_code}): {resp.text}"
        return resp.json()

    async def add_member(
        self, token: str, team_id: str, email: str, role: str = "member"
    ) -> dict[str, Any]:
        resp = await self.client.post(
            f"/api/v1/teams/{team_id}/members",
            headers=self.auth_headers(token),
            json={"email": email, "role": role},
        )
        assert resp.status_code == 201, f"add_member failed ({resp.status_code}): {resp.text}"
        return resp.json()

    async def _ingest_uploaded_doc_inprocess(self, doc_dict: dict[str, Any]) -> None:
        """Run services/worker parsing, contextual chunking, embeddings, and graph extraction."""
        if self.app is None or not hasattr(self.app, "_test_container"):
            return
        container = self.app._test_container
        doc_id = UUID(doc_dict["id"])
        team_id = UUID(doc_dict["team_id"])
        pg_doc = container.postgres.documents.get(doc_id)
        if pg_doc is None:
            return
        file_key = pg_doc["file_key"]
        raw_bytes, _ = container.minio.objects[file_key]

        from app.services.embeddings import deterministic_dense_embedding  # type: ignore
        from worker.config import WorkerSettings  # type: ignore
        from worker.pipeline.chunker import build_contextual_chunks  # type: ignore
        from worker.pipeline.graph_extractor import extract_graph_triples  # type: ignore
        from worker.pipeline.parser import parse_document_bytes  # type: ignore

        sections, page_count = parse_document_bytes(
            data=raw_bytes,
            filename=pg_doc["filename"],
            content_type=pg_doc.get("content_type") or "text/plain",
        )
        chunks = build_contextual_chunks(
            doc_id=doc_id,
            title=pg_doc["title"],
            sections=sections,
        )
        for ch in chunks:
            container.qdrant.add_chunk(
                chunk_id=ch.chunk_id,
                doc_id=doc_id,
                team_id=team_id,
                title=pg_doc["title"],
                page_number=ch.page_number,
                section_title=ch.section_title,
                visibility=pg_doc["visibility"],
                discoverable=bool(pg_doc["discoverable"]),
                text=ch.text,
                dense_vector=deterministic_dense_embedding(ch.contextual_text),
            )

        entities, relations = await extract_graph_triples(
            team_id=team_id,
            chunks=chunks,
            settings=WorkerSettings(environment="test"),
        )
        entity_names = {e["id"]: e["name"] for e in entities}
        for rel in relations:
            container.neo4j.add_edge(
                doc_id=doc_id,
                team_id=team_id,
                visibility=pg_doc["visibility"],
                source_name=entity_names.get(rel["source_id"], rel["source_id"]),
                relation_type=rel["type"],
                target_name=entity_names.get(rel["target_id"], rel["target_id"]),
                evidence=rel.get("evidence", ""),
            )

        pg_doc["status"] = "READY"
        pg_doc["page_count"] = page_count
        pg_doc["chunk_count"] = len(chunks)

    async def upload_text_document(
        self,
        token: str,
        team_id: str,
        *,
        title: str,
        filename: str,
        content: str,
        visibility: str,
        discoverable: bool = False,
    ) -> dict[str, Any]:
        files = {"file": (filename, content.encode("utf-8"), "text/plain")}
        data = {
            "team_id": team_id,
            "title": title,
            "visibility": visibility,
            "discoverable": "true" if discoverable else "false",
        }
        resp = await self.client.post(
            "/api/v1/documents/upload",
            headers=self.auth_headers(token),
            files=files,
            data=data,
        )
        assert resp.status_code in (200, 202), f"upload failed ({resp.status_code}): {resp.text}"
        uploaded = resp.json()
        await self._ingest_uploaded_doc_inprocess(uploaded)
        return uploaded

    async def list_documents(self, token: str, team_id: str) -> dict[str, Any]:
        resp = await self.client.get(
            "/api/v1/documents",
            headers=self.auth_headers(token),
            params={"team_id": team_id},
        )
        assert resp.status_code == 200, f"list_documents failed ({resp.status_code}): {resp.text}"
        return resp.json()

    async def get_document_status(self, token: str, doc_id: str) -> Any:
        return await self.client.get(
            f"/api/v1/documents/{doc_id}/status",
            headers=self.auth_headers(token),
        )

    async def update_visibility(
        self, token: str, doc_id: str, visibility: str, discoverable: bool
    ) -> Any:
        return await self.client.patch(
            f"/api/v1/documents/{doc_id}/visibility",
            headers=self.auth_headers(token),
            json={"visibility": visibility, "discoverable": discoverable},
        )

    async def query_qa(
        self, token: str, team_id: str, query: str, top_k: int = 6
    ) -> dict[str, Any]:
        resp = await self.client.post(
            "/api/v1/qa/query",
            headers=self.auth_headers(token),
            json={"team_id": team_id, "query": query, "top_k": top_k},
        )
        assert resp.status_code == 200, f"qa/query failed ({resp.status_code}): {resp.text}"
        assert "text/event-stream" in resp.headers.get("content-type", "")
        return collect_qa_sse_summary(resp.text)

    async def create_access_request(
        self, token: str, doc_id: str, reason: str | None = None
    ) -> Any:
        return await self.client.post(
            "/api/v1/access-requests",
            headers=self.auth_headers(token),
            json={"doc_id": doc_id, "reason": reason},
        )

    async def decide_access_request(
        self,
        token: str,
        request_id: str,
        decision: str,
        expires_in_hours: int | None = None,
    ) -> Any:
        payload: dict[str, Any] = {"decision": decision}
        if expires_in_hours is not None:
            payload["expires_in_hours"] = expires_in_hours
        return await self.client.post(
            f"/api/v1/access-requests/{request_id}/decide",
            headers=self.auth_headers(token),
            json=payload,
        )

    async def get_inbox(self, token: str, team_id: str | None = None, status: str | None = None) -> dict[str, Any]:
        params = {k: v for k, v in {"team_id": team_id, "status": status}.items() if v}
        resp = await self.client.get(
            "/api/v1/access-requests/inbox",
            headers=self.auth_headers(token),
            params=params,
        )
        assert resp.status_code == 200, f"inbox failed ({resp.status_code}): {resp.text}"
        return resp.json()

    async def get_sent(self, token: str, team_id: str | None = None, status: str | None = None) -> dict[str, Any]:
        params = {k: v for k, v in {"team_id": team_id, "status": status}.items() if v}
        resp = await self.client.get(
            "/api/v1/access-requests/sent",
            headers=self.auth_headers(token),
            params=params,
        )
        assert resp.status_code == 200, f"sent failed ({resp.status_code}): {resp.text}"
        return resp.json()


def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()
