"""Async Redis store for Pub/Sub real-time notifications and sliding-window rate limits."""

from __future__ import annotations

import json
import logging
from collections.abc import AsyncIterator
from typing import Any
from uuid import UUID

import redis.asyncio as aioredis

from app.core.rate_limit import redis_sliding_window_check

logger = logging.getLogger("teamvault.redis")


def notification_channel(user_id: UUID | str) -> str:
    """Return canonical Redis Pub/Sub channel name for a user's SSE notifications."""
    return f"teamvault:notifications:{user_id}"


class RedisStore:
    """Async Redis client for Pub/Sub SSE notifications and sliding-window rate limiting."""

    def __init__(self, redis_url: str) -> None:
        self._redis_url = redis_url
        self._client: aioredis.Redis | None = None

    async def open(self) -> None:
        if self._client is None:
            self._client = aioredis.from_url(self._redis_url, decode_responses=True)

    async def close(self) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    def _get_client(self) -> aioredis.Redis:
        if self._client is None:
            self._client = aioredis.from_url(self._redis_url, decode_responses=True)
        return self._client

    async def publish_notification(
        self, *, user_id: UUID, event_type: str, data: dict[str, Any]
    ) -> None:
        client = self._get_client()
        payload = json.dumps({"event": event_type, "data": data}, default=str)
        await client.publish(notification_channel(user_id), payload)

    async def subscribe_notifications(
        self, *, user_id: UUID
    ) -> AsyncIterator[tuple[str, dict[str, Any]]]:
        client = self._get_client()
        pubsub = client.pubsub()
        channel = notification_channel(user_id)
        await pubsub.subscribe(channel)
        yield ("__subscribed__", {})
        try:
            while True:
                msg = await pubsub.get_message(ignore_subscribe_messages=True, timeout=1.0)
                if msg is None:
                    yield ("__idle__", {})
                    continue
                raw = msg.get("data")
                if not isinstance(raw, str):
                    continue
                try:
                    parsed = json.loads(raw)
                    event_type = str(parsed.get("event") or "message")
                    data = parsed.get("data")
                    if isinstance(data, dict):
                        yield (event_type, data)
                except json.JSONDecodeError:
                    logger.warning("Ignoring malformed Pub/Sub notification payload")
        finally:
            await pubsub.unsubscribe(channel)
            await pubsub.aclose()

    async def check_rate_limit(
        self, *, key: str, limit: int, window_seconds: int
    ) -> tuple[bool, int, int]:
        client = self._get_client()
        return await redis_sliding_window_check(
            client, key=key, limit=limit, window_seconds=window_seconds
        )

    async def get_json(self, key: str) -> Any | None:
        client = self._get_client()
        raw = await client.get(key)
        if not raw:
            return None
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return None

    async def set_json(self, key: str, value: Any, *, ttl_seconds: int) -> None:
        client = self._get_client()
        await client.set(key, json.dumps(value, default=str), ex=ttl_seconds)

    async def delete_prefix(self, prefix: str) -> None:
        client = self._get_client()
        keys = [k async for k in client.scan_iter(match=f"{prefix}*")]
        if keys:
            await client.delete(*keys)
