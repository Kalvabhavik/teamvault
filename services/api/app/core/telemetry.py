"""Correlation ID context, OpenTelemetry tracing, and Langfuse trace helpers."""

from __future__ import annotations

import logging
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any

from opentelemetry import trace
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider

from app.core.config import Settings

logger = logging.getLogger("teamvault.telemetry")

correlation_id_var: ContextVar[str] = ContextVar("correlation_id", default="")

_tracer_initialized = False


def init_telemetry(settings: Settings) -> None:
    """Configure OpenTelemetry TracerProvider safely (no-op if already initialized)."""
    global _tracer_initialized
    if _tracer_initialized:
        return
    resource = Resource.create({"service.name": settings.otel_service_name})
    provider = TracerProvider(resource=resource)
    trace.set_tracer_provider(provider)
    _tracer_initialized = True


def get_tracer(name: str = "teamvault.api") -> trace.Tracer:
    """Return an OpenTelemetry tracer."""
    return trace.get_tracer(name)


def new_trace_id() -> str:
    """Generate a compact trace identifier suitable for Langfuse & SSE metadata."""
    return f"lf-trace-{uuid.uuid4().hex[:16]}"


class LangfuseTracker:
    """Optional Langfuse trace wrapper that degrades cleanly when keys/host are absent."""

    def __init__(self, settings: Settings) -> None:
        self._enabled = bool(
            settings.langfuse_public_key
            and settings.langfuse_secret_key
            and not settings.langfuse_public_key.startswith("pk-lf-local-dev")
            and settings.environment != "test"
        )
        self._client: Any = None
        if self._enabled:
            try:
                from langfuse import Langfuse

                self._client = Langfuse(
                    public_key=settings.langfuse_public_key,
                    secret_key=settings.langfuse_secret_key,
                    host=settings.langfuse_host,
                )
            except Exception as exc:  # noqa: BLE001
                logger.debug("Langfuse initialization skipped: %s", exc)
                self._client = None

    @contextmanager
    def trace_qa(
        self,
        *,
        trace_id: str,
        user_id: str,
        team_id: str,
        query: str,
    ) -> Iterator[dict[str, Any]]:
        """Create an OTel span + optional Langfuse trace record for a Q&A request."""
        tracer = get_tracer("teamvault.qa")
        meta: dict[str, Any] = {"trace_id": trace_id}
        lf_trace = None
        if self._client is not None:
            try:
                lf_trace = self._client.trace(
                    id=trace_id,
                    name="qa_query",
                    user_id=user_id,
                    metadata={"team_id": team_id},
                    input={"query": query},
                )
            except Exception:  # noqa: BLE001
                lf_trace = None

        with tracer.start_as_current_span("qa.query") as span:
            span.set_attribute("teamvault.trace_id", trace_id)
            span.set_attribute("teamvault.user_id", user_id)
            span.set_attribute("teamvault.team_id", team_id)
            try:
                yield meta
            finally:
                if lf_trace is not None:
                    try:
                        lf_trace.update(output=meta)
                    except Exception as exc:  # noqa: BLE001
                        logger.debug("Langfuse trace update failed: %s", exc)
