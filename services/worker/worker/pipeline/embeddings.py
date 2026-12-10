"""Dense + Sparse BM25 embedding generator aligned with API query vectorization."""

from __future__ import annotations

import hashlib
import math
import re
from collections import Counter

from worker.config import WorkerSettings

_TOKEN_RE = re.compile(r"[a-z0-9]{2,}")
_STOPWORDS = frozenset(
    {
        "the",
        "and",
        "for",
        "that",
        "this",
        "with",
        "from",
        "what",
        "which",
        "where",
        "when",
        "who",
        "how",
        "are",
        "was",
        "were",
        "is",
        "in",
        "on",
        "of",
        "to",
        "a",
        "an",
        "be",
        "by",
        "or",
        "as",
        "it",
        "at",
    }
)


def tokenize(text: str) -> list[str]:
    tokens = _TOKEN_RE.findall(text.lower())
    return [t for t in tokens if t not in _STOPWORDS] or tokens


def deterministic_dense_embedding(text: str, dim: int = 1536) -> list[float]:
    vec = [0.0] * dim
    tokens = tokenize(text)
    if not tokens:
        vec[0] = 1.0
        return vec

    features: list[tuple[str, float]] = []
    counts = Counter(tokens)
    for tok, cnt in counts.items():
        features.append((f"w:{tok}", 1.0 + math.log(cnt)))
    for i in range(len(tokens) - 1):
        features.append((f"bg:{tokens[i]}_{tokens[i + 1]}", 1.25))

    for feat, weight in features:
        digest = hashlib.blake2b(feat.encode("utf-8"), digest_size=16).digest()
        idx1 = int.from_bytes(digest[:4], "little") % dim
        idx2 = int.from_bytes(digest[4:8], "little") % dim
        sign1 = 1.0 if (digest[8] & 1) == 0 else -1.0
        sign2 = 1.0 if (digest[9] & 1) == 0 else -1.0
        vec[idx1] += sign1 * weight
        vec[idx2] += sign2 * (weight * 0.5)

    norm = math.sqrt(sum(v * v for v in vec))
    if norm > 0:
        vec = [v / norm for v in vec]
    return vec


def deterministic_sparse_bm25(text: str) -> tuple[list[int], list[float]]:
    tokens = tokenize(text)
    if not tokens:
        return [], []
    counts = Counter(tokens)
    bucket_weights: dict[int, float] = {}
    for tok, tf in counts.items():
        digest = hashlib.blake2b(tok.encode("utf-8"), digest_size=8).digest()
        bucket = int.from_bytes(digest[:4], "little") % 200_000
        weight = (tf * 2.2) / (tf + 1.2)
        bucket_weights[bucket] = bucket_weights.get(bucket, 0.0) + weight

    sorted_items = sorted(bucket_weights.items())
    return [k for k, _ in sorted_items], [v for _, v in sorted_items]


def _has_embedding_api_key(settings: WorkerSettings) -> bool:
    if settings.environment == "test":
        return False
    model = settings.embedding_model.lower()
    if "gemini" in model:
        return bool(settings.gemini_api_key)
    return bool(settings.openai_api_key)


async def embed_chunks(
    texts: list[str], settings: WorkerSettings
) -> list[tuple[list[float], list[int], list[float]]]:
    """Generate `(dense, sparse_indices, sparse_values)` for each contextual chunk text."""
    if not texts:
        return []

    sparse_list = [deterministic_sparse_bm25(t) for t in texts]
    dense_list: list[list[float]] | None = None

    if _has_embedding_api_key(settings):
        try:
            import litellm

            resp = await litellm.aembedding(model=settings.embedding_model, input=texts)
            candidates = [list(item["embedding"]) for item in resp.data]
            if len(candidates) == len(texts) and all(
                len(v) == settings.qdrant_dense_dim for v in candidates
            ):
                dense_list = candidates
        except Exception:  # noqa: BLE001
            dense_list = None

    if dense_list is None:
        dense_list = [
            deterministic_dense_embedding(t, dim=settings.qdrant_dense_dim) for t in texts
        ]

    return [
        (dense_list[i], sparse_list[i][0], sparse_list[i][1]) for i in range(len(texts))
    ]
