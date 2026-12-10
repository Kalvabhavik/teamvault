"""Redis sliding-window rate limiter with atomic ZSET pipeline."""

from __future__ import annotations

import time
import uuid
from dataclasses import dataclass
from typing import Protocol

from app.core.errors import AppError, ErrorCode


class RateLimiterBackend(Protocol):
    """Protocol for sliding-window rate limit storage."""

    async def check_rate_limit(
        self, *, key: str, limit: int, window_seconds: int
    ) -> tuple[bool, int, int]:
        """Return (allowed, remaining, retry_after_seconds)."""


@dataclass
class SlidingWindowRateLimiter:
    """Sliding-window rate limiter backed by Redis ZSET or an in-memory store."""

    backend: RateLimiterBackend

    async def enforce(self, *, key: str, limit: int, window_seconds: int) -> dict[str, int]:
        """Enforce rate limit, raising 429 AppError when exhausted."""
        allowed, remaining, retry_after = await self.backend.check_rate_limit(
            key=key,
            limit=limit,
            window_seconds=window_seconds,
        )
        if not allowed:
            raise AppError(
                status_code=429,
                code=ErrorCode.RATE_LIMITED,
                message="Rate limit exceeded. Please retry shortly.",
                details={
                    "limit": limit,
                    "window_seconds": window_seconds,
                    "retry_after_seconds": retry_after,
                },
            )
        return {"limit": limit, "remaining": remaining}


class InMemoryRateLimiterBackend:
    """Deterministic in-memory sliding-window backend for unit tests."""

    def __init__(self) -> None:
        self._windows: dict[str, list[float]] = {}

    async def check_rate_limit(
        self, *, key: str, limit: int, window_seconds: int
    ) -> tuple[bool, int, int]:
        now = time.monotonic()
        cutoff = now - window_seconds
        entries = [ts for ts in self._windows.get(key, []) if ts > cutoff]
        if len(entries) >= limit:
            oldest = entries[0]
            retry_after = max(1, int(window_seconds - (now - oldest)) + 1)
            self._windows[key] = entries
            return False, 0, retry_after
        entries.append(now)
        self._windows[key] = entries
        return True, max(0, limit - len(entries)), 0


async def redis_sliding_window_check(
    redis_client: object, *, key: str, limit: int, window_seconds: int
) -> tuple[bool, int, int]:
    """Execute a Redis ZSET sliding-window check atomically."""
    now_ms = int(time.time() * 1000)
    window_ms = window_seconds * 1000
    cutoff_ms = now_ms - window_ms
    member = f"{now_ms}:{uuid.uuid4().hex[:8]}"

    pipe = redis_client.pipeline(transaction=True)  # type: ignore[attr-defined]
    pipe.zremrangebyscore(key, 0, cutoff_ms)
    pipe.zcard(key)
    pipe.zadd(key, {member: now_ms})
    pipe.pexpire(key, window_ms)
    results = await pipe.execute()

    current_count = int(results[1])
    if current_count >= limit:
        # Remove the speculative member we just added so failed requests don't consume slots
        await redis_client.zrem(key, member)  # type: ignore[attr-defined]
        oldest = await redis_client.zrange(key, 0, 0, withscores=True)  # type: ignore[attr-defined]
        if oldest:
            oldest_ms = int(oldest[0][1])
            retry_after = max(1, int((oldest_ms + window_ms - now_ms) / 1000) + 1)
        else:
            retry_after = window_seconds
        return False, 0, retry_after

    remaining = max(0, limit - (current_count + 1))
    return True, remaining, 0
