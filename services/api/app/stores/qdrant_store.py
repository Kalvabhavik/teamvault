"""Async Qdrant client for Hybrid (Dense + Sparse BM25) search and Discovery probe."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from qdrant_client import AsyncQdrantClient, models

from app.core.config import Settings


class QdrantStore:
    """Async Qdrant vector + lexical store supporting tenant-scoped hybrid search."""

    def __init__(self, settings: Settings) -> None:
        self._url = settings.qdrant_url
        self._api_key = settings.qdrant_api_key or None
        self._collection = settings.qdrant_collection
        self._client: AsyncQdrantClient | None = None

    async def open(self) -> None:
        if self._client is None:
            self._client = AsyncQdrantClient(url=self._url, api_key=self._api_key)

    async def close(self) -> None:
        if self._client is not None:
            await self._client.close()
            self._client = None

    def _get_client(self) -> AsyncQdrantClient:
        if self._client is None:
            self._client = AsyncQdrantClient(url=self._url, api_key=self._api_key)
        return self._client

    async def hybrid_search(
        self,
        *,
        team_id: UUID,
        allowed_doc_ids: list[UUID],
        dense_vector: list[float],
        sparse_indices: list[int],
        sparse_values: list[float],
        limit: int,
    ) -> list[dict[str, Any]]:
        if not allowed_doc_ids:
            return []

        client = self._get_client()
        allowed_strs = [str(d) for d in allowed_doc_ids]
        query_filter = models.Filter(
            must=[
                models.FieldCondition(
                    key="team_id",
                    match=models.MatchValue(value=str(team_id)),
                ),
                models.FieldCondition(
                    key="doc_id",
                    match=models.MatchAny(any=allowed_strs),
                ),
            ]
        )

        prefetch = [
            models.Prefetch(
                query=dense_vector,
                using="dense",
                filter=query_filter,
                limit=max(limit * 2, 12),
            )
        ]
        if sparse_indices and sparse_values:
            prefetch.append(
                models.Prefetch(
                    query=models.SparseVector(
                        indices=sparse_indices,
                        values=sparse_values,
                    ),
                    using="bm25_sparse",
                    filter=query_filter,
                    limit=max(limit * 2, 12),
                )
            )

        resp = await client.query_points(
            collection_name=self._collection,
            prefetch=prefetch,
            query=models.FusionQuery(fusion=models.Fusion.RRF),
            limit=limit,
            with_payload=True,
        )

        results: list[dict[str, Any]] = []
        for point in resp.points:
            payload = point.payload or {}
            results.append(
                {
                    "chunk_id": str(payload.get("chunk_id") or point.id),
                    "doc_id": str(payload.get("doc_id", "")),
                    "team_id": str(payload.get("team_id", "")),
                    "title": str(payload.get("title", "Document")),
                    "page_number": int(payload.get("page_number") or 1),
                    "section_title": str(payload.get("section_title") or "General"),
                    "text": str(payload.get("text") or ""),
                    "contextual_header": str(payload.get("contextual_header") or ""),
                    "score": float(point.score or 0.0),
                    "source": "qdrant",
                }
            )
        return results

    async def discovery_probe(
        self,
        *,
        team_id: UUID,
        excluded_doc_ids: list[UUID],
        dense_vector: list[float],
        sparse_indices: list[int],
        sparse_values: list[float],
        score_threshold: float,
        limit: int = 10,
    ) -> list[UUID]:
        """Probe private+discoverable chunks and immediately return ONLY matched doc_ids.

        Note: `with_payload=["doc_id"]` avoids even transferring private text over the wire,
        and no text or score is ever returned from this method.
        """
        client = self._get_client()
        must_not: list[models.Condition] = []
        if excluded_doc_ids:
            must_not.append(
                models.FieldCondition(
                    key="doc_id",
                    match=models.MatchAny(any=[str(d) for d in excluded_doc_ids]),
                )
            )

        query_filter = models.Filter(
            must=[
                models.FieldCondition(
                    key="team_id",
                    match=models.MatchValue(value=str(team_id)),
                ),
                models.FieldCondition(
                    key="visibility",
                    match=models.MatchValue(value="private"),
                ),
                models.FieldCondition(
                    key="discoverable",
                    match=models.MatchValue(value=True),
                ),
            ],
            must_not=must_not or None,
        )

        resp = await client.query_points(
            collection_name=self._collection,
            query=dense_vector,
            using="dense",
            query_filter=query_filter,
            score_threshold=score_threshold,
            limit=limit,
            with_payload=["doc_id"],
        )

        matched_doc_ids: list[UUID] = []
        seen: set[UUID] = set()
        for point in resp.points:
            doc_id_raw = (point.payload or {}).get("doc_id")
            if not doc_id_raw:
                continue
            try:
                doc_uuid = UUID(str(doc_id_raw))
            except ValueError:
                continue
            if doc_uuid not in seen:
                seen.add(doc_uuid)
                matched_doc_ids.append(doc_uuid)
        return matched_doc_ids

    async def update_document_visibility(
        self, *, doc_id: UUID, visibility: str, discoverable: bool
    ) -> None:
        client = self._get_client()
        doc_filter = models.Filter(
            must=[
                models.FieldCondition(
                    key="doc_id",
                    match=models.MatchValue(value=str(doc_id)),
                )
            ]
        )
        await client.set_payload(
            collection_name=self._collection,
            payload={"visibility": visibility, "discoverable": discoverable},
            points=doc_filter,
        )
