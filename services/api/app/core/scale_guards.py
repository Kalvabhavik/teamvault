"""Concurrency guards, Redis PEP caching, and authorized semantic query caching for 200+ users."""

from __future__ import annotations

import asyncio
import hashlib
import json
import time
from typing import Any
from uuid import UUID


class PermissionAndQueryCache:
    """Short-TTL cache for OpenFGA allowed_doc_ids and single-turn authorized Q&A answers.

    Works with either a live Redis client (multi-worker safe) or an in-memory dict fallback.
    """

    def __init__(self, redis_store: Any | None = None) -> None:
        self._redis_store = redis_store
        self._mem_perms: dict[str, tuple[float, list[str]]] = {}
        self._mem_qa: dict[str, tuple[float, dict[str, Any]]] = {}

    def _perm_key(self, team_id: UUID, user_id: UUID) -> str:
        return f"teamvault:perm:{team_id}:{user_id}"

    @staticmethod
    def _allowed_hash(allowed_doc_ids: list[UUID]) -> str:
        joined = ",".join(sorted(str(d) for d in allowed_doc_ids))
        return hashlib.sha256(joined.encode("utf-8")).hexdigest()[:16]

    def _qa_key(self, team_id: UUID, allowed_doc_ids: list[UUID], query: str) -> str:
        norm = " ".join(query.lower().split())
        qhash = hashlib.sha256(norm.encode("utf-8")).hexdigest()[:24]
        ahash = self._allowed_hash(allowed_doc_ids)
        return f"teamvault:qacache:{team_id}:{ahash}:{qhash}"

    async def get_cached_allowed_docs(
        self, *, team_id: UUID, user_id: UUID
    ) -> list[UUID] | None:
        key = self._perm_key(team_id, user_id)
        if self._redis_store is not None and hasattr(self._redis_store, "get_json"):
            data = await self._redis_store.get_json(key)
            if isinstance(data, list):
                return [UUID(str(x)) for x in data]
            return None
        entry = self._mem_perms.get(key)
        if entry and entry[0] > time.monotonic():
            return [UUID(x) for x in entry[1]]
        self._mem_perms.pop(key, None)
        return None

    async def set_cached_allowed_docs(
        self, *, team_id: UUID, user_id: UUID, doc_ids: list[UUID], ttl_seconds: int = 15
    ) -> None:
        key = self._perm_key(team_id, user_id)
        vals = [str(d) for d in doc_ids]
        if self._redis_store is not None and hasattr(self._redis_store, "set_json"):
            await self._redis_store.set_json(key, vals, ttl_seconds=ttl_seconds)
            return
        self._mem_perms[key] = (time.monotonic() + ttl_seconds, vals)

    async def invalidate_team_user(self, *, team_id: UUID, user_id: UUID | None = None) -> None:
        prefix = f"teamvault:perm:{team_id}:{user_id}" if user_id else f"teamvault:perm:{team_id}:"
        if self._redis_store is not None and hasattr(self._redis_store, "delete_prefix"):
            await self._redis_store.delete_prefix(prefix)
            await self._redis_store.delete_prefix(f"teamvault:qacache:{team_id}:")
            return
        for k in [k for k in self._mem_perms if k.startswith(prefix)]:
            self._mem_perms.pop(k, None)
        qa_prefix = f"teamvault:qacache:{team_id}:"
        for k in [k for k in self._mem_qa if k.startswith(qa_prefix)]:
            self._mem_qa.pop(k, None)

    async def get_cached_qa_result(
        self, *, team_id: UUID, allowed_doc_ids: list[UUID], query: str
    ) -> dict[str, Any] | None:
        key = self._qa_key(team_id, allowed_doc_ids, query)
        if self._redis_store is not None and hasattr(self._redis_store, "get_json"):
            data = await self._redis_store.get_json(key)
            return data if isinstance(data, dict) else None
        entry = self._mem_qa.get(key)
        if entry and entry[0] > time.monotonic():
            return json.loads(json.dumps(entry[1]))
        self._mem_qa.pop(key, None)
        return None

    async def set_cached_qa_result(
        self,
        *,
        team_id: UUID,
        allowed_doc_ids: list[UUID],
        query: str,
        payload: dict[str, Any],
        ttl_seconds: int = 60,
    ) -> None:
        key = self._qa_key(team_id, allowed_doc_ids, query)
        if self._redis_store is not None and hasattr(self._redis_store, "set_json"):
            await self._redis_store.set_json(key, payload, ttl_seconds=ttl_seconds)
            return
        self._mem_qa[key] = (time.monotonic() + ttl_seconds, payload)


class LLMConcurrencyLimiter:
    """Bounds concurrent upstream LLM streams and provides a fast-fail circuit breaker."""

    def __init__(self, *, max_concurrent: int = 64, failure_threshold: int = 5, reset_seconds: float = 15.0) -> None:
        self._semaphore = asyncio.Semaphore(max_concurrent)
        self._failure_threshold = failure_threshold
        self._reset_seconds = reset_seconds
        self._failures = 0
        self._opened_until = 0.0

    def is_circuit_open(self) -> bool:
        if self._opened_until <= 0:
            return False
        if time.monotonic() >= self._opened_until:
            self._opened_until = 0.0
            self._failures = 0
            return False
        return True

    def record_success(self) -> None:
        self._failures = 0
        self._opened_until = 0.0

    def record_failure(self) -> None:
        self._failures += 1
        if self._failures >= self._failure_threshold:
            self._opened_until = time.monotonic() + self._reset_seconds

    @property
    def semaphore(self) -> asyncio.Semaphore:
        return self._semaphore
