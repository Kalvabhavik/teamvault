#!/usr/bin/env python3
"""Idempotent Qdrant collection initializer for TeamVault.

Creates the `document_chunks` collection configured for Hybrid Search:
  - Named dense vector: `dense` (COSINE similarity)
  - Named sparse vector: `bm25_sparse` (BM25 with Qdrant IDF modifier)
And ensures payload indexes exist on `team_id` (tenant), `doc_id`,
`visibility`, `discoverable`, and `chunk_id`.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request

DEFAULT_COLLECTION = "document_chunks"
DEFAULT_DENSE_DIM = 1536


def _init_via_qdrant_client(qdrant_url: str, api_key: str | None, collection: str, dense_dim: int) -> None:
    """Initialize collection and payload indexes using `qdrant-client`."""
    from qdrant_client import QdrantClient, models  # type: ignore

    client = QdrantClient(url=qdrant_url, api_key=api_key or None)
    exists = client.collection_exists(collection_name=collection)

    if not exists:
        client.create_collection(
            collection_name=collection,
            vectors_config={
                "dense": models.VectorParams(
                    size=dense_dim,
                    distance=models.Distance.COSINE,
                )
            },
            sparse_vectors_config={
                "bm25_sparse": models.SparseVectorParams(
                    modifier=models.Modifier.IDF,
                )
            },
        )
        print(f"[create] Created Qdrant collection '{collection}' (dense={dense_dim}, bm25_sparse=IDF)")
    else:
        print(f"[skip] Qdrant collection '{collection}' already exists")

    # Payload indexes (idempotent in Qdrant)
    client.create_payload_index(
        collection_name=collection,
        field_name="team_id",
        field_schema=models.KeywordIndexParams(
            type=models.KeywordIndexType.KEYWORD,
            is_tenant=True,
        ),
    )
    for keyword_field in ("doc_id", "visibility", "chunk_id"):
        client.create_payload_index(
            collection_name=collection,
            field_name=keyword_field,
            field_schema=models.PayloadSchemaType.KEYWORD,
        )
    client.create_payload_index(
        collection_name=collection,
        field_name="discoverable",
        field_schema=models.PayloadSchemaType.BOOL,
    )
    print(f"[ok]   Verified payload indexes on '{collection}' (team_id, doc_id, visibility, discoverable, chunk_id)")


def _http_request(method: str, url: str, api_key: str | None, payload: dict | None = None) -> tuple[int, dict]:
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["api-key"] = api_key
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            body = resp.read().decode("utf-8")
            return resp.status, json.loads(body) if body else {}
    except urllib.error.HTTPError as err:
        body = err.read().decode("utf-8")
        return err.code, json.loads(body) if body else {"error": str(err)}


def _init_via_http(qdrant_url: str, api_key: str | None, collection: str, dense_dim: int) -> None:
    """Fallback stdlib HTTP initializer when `qdrant-client` is not installed."""
    base = qdrant_url.rstrip("/")
    status, _ = _http_request("GET", f"{base}/collections/{collection}", api_key)
    if status == 404:
        code, resp = _http_request(
            "PUT",
            f"{base}/collections/{collection}",
            api_key,
            {
                "vectors": {"dense": {"size": dense_dim, "distance": "Cosine"}},
                "sparse_vectors": {"bm25_sparse": {"modifier": "idf"}},
            },
        )
        if code not in (200, 201):
            raise RuntimeError(f"Failed creating Qdrant collection ({code}): {resp}")
        print(f"[create] Created Qdrant collection '{collection}' via HTTP REST")
    elif status == 200:
        print(f"[skip] Qdrant collection '{collection}' already exists")
    else:
        raise RuntimeError(f"Unexpected Qdrant status ({status}) checking collection '{collection}'")

    indexes = [
        ("team_id", {"type": "keyword", "is_tenant": True}),
        ("doc_id", "keyword"),
        ("visibility", "keyword"),
        ("discoverable", "bool"),
        ("chunk_id", "keyword"),
    ]
    for field_name, field_schema in indexes:
        code, resp = _http_request(
            "PUT",
            f"{base}/collections/{collection}/index",
            api_key,
            {"field_name": field_name, "field_schema": field_schema},
        )
        if code not in (200, 201):
            raise RuntimeError(f"Failed creating index '{field_name}' ({code}): {resp}")
    print(f"[ok]   Verified payload indexes on '{collection}' via HTTP REST")


def init_qdrant() -> None:
    """Ensure Qdrant collection and payload indexes exist idempotently."""
    qdrant_url = os.getenv("QDRANT_URL", "http://localhost:6333")
    api_key = os.getenv("QDRANT_API_KEY") or None
    collection = os.getenv("QDRANT_COLLECTION", DEFAULT_COLLECTION)
    dense_dim = int(os.getenv("QDRANT_DENSE_DIM", str(DEFAULT_DENSE_DIM)))

    try:
        import qdrant_client  # type: ignore # noqa: F401

        _init_via_qdrant_client(qdrant_url, api_key, collection, dense_dim)
    except ImportError:
        _init_via_http(qdrant_url, api_key, collection, dense_dim)


def main() -> int:
    try:
        init_qdrant()
        return 0
    except Exception as exc:  # noqa: BLE001
        print(f"Qdrant init error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
