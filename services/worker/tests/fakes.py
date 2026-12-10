"""In-memory test doubles for worker outbox relay, parser, and ingestion tests."""

from __future__ import annotations

import json
from typing import Any
from uuid import UUID, uuid4


class FakeWorkerPostgres:
    def __init__(self) -> None:
        self.outbox: list[dict[str, Any]] = []
        self.documents: dict[UUID, dict[str, Any]] = {}

    def add_pending_event(
        self, *, doc_id: UUID, payload: dict[str, Any], idempotency_key: str
    ) -> dict[str, Any]:
        row = {
            "id": uuid4(),
            "aggregate_type": "document",
            "aggregate_id": doc_id,
            "event_type": "document.uploaded",
            "payload_json": payload,
            "idempotency_key": idempotency_key,
            "status": "PENDING",
            "processed_at": None,
            "retry_count": 0,
            "last_error": None,
        }
        self.outbox.append(row)
        return row

    async def fetch_and_dispatch_outbox(self, *, batch_size: int, publish_fn: Any) -> int:
        dispatched = 0
        pending = [r for r in self.outbox if r["processed_at"] is None and r["status"] == "PENDING"][
            :batch_size
        ]
        for row in pending:
            try:
                await publish_fn(
                    {
                        "event_id": str(row["id"]),
                        "aggregate_type": row["aggregate_type"],
                        "aggregate_id": str(row["aggregate_id"]),
                        "event_type": row["event_type"],
                        "payload_json": json.dumps(row["payload_json"]),
                        "idempotency_key": row["idempotency_key"],
                    }
                )
                row["status"] = "DISPATCHED"
                row["processed_at"] = "now"
                row["last_error"] = None
                dispatched += 1
            except Exception as exc:  # noqa: BLE001
                row["retry_count"] += 1
                row["last_error"] = str(exc)
        return dispatched

    async def get_document(self, doc_id: UUID) -> dict[str, Any] | None:
        d = self.documents.get(doc_id)
        return dict(d) if d else None

    async def update_document_status(
        self,
        *,
        doc_id: UUID,
        status: str,
        page_count: int | None = None,
        chunk_count: int | None = None,
        error_message: str | None = None,
    ) -> dict[str, Any] | None:
        d = self.documents.get(doc_id)
        if not d:
            return None
        d["status"] = status
        if page_count is not None:
            d["page_count"] = page_count
        if chunk_count is not None:
            d["chunk_count"] = chunk_count
        d["error_message"] = error_message
        return dict(d)


class FakeWorkerMinIO:
    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}

    async def download_bytes(self, file_key: str) -> bytes:
        if file_key not in self.objects:
            raise FileNotFoundError(f"Missing object: {file_key}")
        return self.objects[file_key]


class FakeWorkerQdrant:
    def __init__(self) -> None:
        self.points: dict[str, dict[str, Any]] = {}

    async def upsert_chunks(self, points: list[dict[str, Any]]) -> None:
        for pt in points:
            self.points[str(pt["point_id"])] = pt


class FakeWorkerNeo4j:
    def __init__(self) -> None:
        self.graphs: list[dict[str, Any]] = []

    async def upsert_document_graph(
        self,
        *,
        doc_id: UUID,
        team_id: UUID,
        visibility: str,
        entities: list[dict[str, Any]],
        relations: list[dict[str, Any]],
    ) -> None:
        self.graphs.append(
            {
                "doc_id": doc_id,
                "team_id": team_id,
                "visibility": visibility,
                "entities": entities,
                "relations": relations,
            }
        )


class FakeWorkerOpenFGA:
    def __init__(self) -> None:
        self.tuples: list[tuple[str, str, str]] = []

    async def write_document_initial_tuples(
        self, *, doc_id: UUID, team_id: UUID, owner_id: UUID, visibility: str
    ) -> None:
        for tup in [
            (f"user:{owner_id}", "owner", f"document:{doc_id}"),
            (f"team:{team_id}", "team", f"document:{doc_id}"),
        ]:
            if tup not in self.tuples:
                self.tuples.append(tup)
        if visibility == "public":
            pub = (f"team:{team_id}#member", "public_viewer", f"document:{doc_id}")
            if pub not in self.tuples:
                self.tuples.append(pub)


class FakeWorkerRedis:
    def __init__(self, fail_xadd: bool = False) -> None:
        self.fail_xadd = fail_xadd
        self.stream: list[tuple[str, dict[str, str]]] = []
        self.acked: list[str] = []
        self.dlq: list[dict[str, Any]] = []
        self.notifications: list[dict[str, Any]] = []
        self._seq = 0

    async def xadd_ingestion_event(self, fields: dict[str, str]) -> str:
        if self.fail_xadd:
            raise ConnectionError("Redis unavailable")
        self._seq += 1
        msg_id = f"{self._seq}-0"
        self.stream.append((msg_id, fields))
        return msg_id

    async def ensure_consumer_group(self) -> None:
        return None

    async def read_stream_batch(
        self, *, consumer_name: str, count: int = 5, block_ms: int = 1000
    ) -> list[tuple[str, dict[str, str]]]:
        batch = [item for item in self.stream if item[0] not in self.acked][:count]
        return batch

    async def ack_stream_message(self, message_id: str) -> None:
        self.acked.append(message_id)

    async def send_to_dlq(self, *, payload: dict[str, Any], error_message: str) -> str:
        self._seq += 1
        msg_id = f"dlq-{self._seq}-0"
        self.dlq.append({"id": msg_id, "payload": payload, "error_message": error_message})
        return msg_id

    async def publish_document_status(
        self,
        *,
        owner_id: UUID,
        doc_id: UUID,
        status: str,
        page_count: int | None,
        error_message: str | None,
    ) -> None:
        self.notifications.append(
            {
                "owner_id": str(owner_id),
                "doc_id": str(doc_id),
                "status": status,
                "page_count": page_count,
                "error_message": error_message,
            }
        )
