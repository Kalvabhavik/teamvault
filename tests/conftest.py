"""Shared fixtures, SSE parser, and LLM prompt-spy utilities for Phase 6 tests.

Supports two execution modes:
1. Live HTTP mode when ``TEAMVAULT_API_URL`` is set (tests run against a live
   FastAPI + Postgres + Redis + MinIO + Qdrant + Neo4j + OpenFGA stack).
2. In-process ASGI mode against ``services/api/app/main.py`` with clean
   dependency-injected test doubles when running offline without Docker.
"""

from __future__ import annotations

import json
import os
import sys
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
API_DIR = REPO_ROOT / "services" / "api"
WORKER_DIR = REPO_ROOT / "services" / "worker"

for p in (str(API_DIR), str(WORKER_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)


def parse_sse_stream(raw_body: str) -> list[dict[str, Any]]:
    """Parse an HTTP text/event-stream body into ordered {event, data} frames."""
    events: list[dict[str, Any]] = []
    current_event = "message"
    data_lines: list[str] = []

    for line in raw_body.splitlines():
        if line == "":
            if data_lines:
                raw_data = "\n".join(data_lines)
                try:
                    parsed: Any = json.loads(raw_data)
                except json.JSONDecodeError:
                    parsed = raw_data
                events.append({"event": current_event, "data": parsed})
                current_event = "message"
                data_lines = []
            continue
        if line.startswith(":"):
            continue
        if line.startswith("event:"):
            current_event = line.split(":", 1)[1].strip()
        elif line.startswith("data:"):
            data_lines.append(line.split(":", 1)[1].lstrip())

    if data_lines:
        raw_data = "\n".join(data_lines)
        try:
            parsed = json.loads(raw_data)
        except json.JSONDecodeError:
            parsed = raw_data
        events.append({"event": current_event, "data": parsed})

    return events


def collect_qa_sse_summary(raw_body: str) -> dict[str, Any]:
    """Aggregate SSE frames from POST /api/v1/qa/query into a structured view."""
    frames = parse_sse_stream(raw_body)
    stages: list[str] = []
    tokens: list[str] = []
    citations: list[dict[str, Any]] = []
    locked_documents: list[dict[str, Any]] = []
    crag_meta: dict[str, Any] | None = None
    done: dict[str, Any] | None = None
    errors: list[dict[str, Any]] = []

    for frame in frames:
        ev = frame["event"]
        data = frame["data"]
        if ev == "status" and isinstance(data, dict):
            stages.append(str(data.get("stage", "")))
        elif ev == "token" and isinstance(data, dict):
            tokens.append(str(data.get("text", "")))
        elif ev == "citations" and isinstance(data, dict):
            citations = list(data.get("citations", []))
        elif ev == "locked_documents" and isinstance(data, dict):
            locked_documents = list(data.get("locked_documents", []))
        elif ev == "crag_meta" and isinstance(data, dict):
            crag_meta = data
        elif ev == "done" and isinstance(data, dict):
            done = data
        elif ev == "error" and isinstance(data, dict):
            errors.append(data)

    return {
        "frames": frames,
        "stages": stages,
        "answer": "".join(tokens),
        "citations": citations,
        "locked_documents": locked_documents,
        "crag_meta": crag_meta,
        "done": done,
        "errors": errors,
    }


@dataclass
class RecordedLLMCall:
    """Single intercepted LLM call for zero-leakage prompt auditing."""

    caller: str
    messages: list[dict[str, Any]]
    raw_prompt_text: str


@dataclass
class PromptSpy:
    """Captures every prompt sent to LiteLLM / CRAG grader / synthesizer."""

    calls: list[RecordedLLMCall] = field(default_factory=list)

    def record(self, caller: str, messages: list[dict[str, Any]] | str) -> None:
        if isinstance(messages, str):
            norm_messages = [{"role": "user", "content": messages}]
            raw = messages
        else:
            norm_messages = list(messages)
            raw = "\n".join(str(m.get("content", "")) for m in norm_messages)
        self.calls.append(RecordedLLMCall(caller=caller, messages=norm_messages, raw_prompt_text=raw))

    def assert_no_canary(self, canary: str) -> None:
        """Fail immediately if a private canary string entered ANY LLM prompt."""
        for call in self.calls:
            assert canary not in call.raw_prompt_text, (
                f"ZERO-LEAKAGE VIOLATION: canary {canary!r} reached LLM caller "
                f"{call.caller!r} in prompt: {call.raw_prompt_text[:300]!r}"
            )

    def clear(self) -> None:
        self.calls.clear()


def make_unique_email(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8]}@college.edu"


def is_live_api_configured() -> bool:
    return bool(os.getenv("TEAMVAULT_API_URL"))


@pytest.fixture
def prompt_spy() -> PromptSpy:
    return PromptSpy()


@pytest.fixture
def sse_parser():
    return parse_sse_stream
