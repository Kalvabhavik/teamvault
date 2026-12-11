"""Dense and sparse BM25 query vectorization with deterministic offline fallback."""

from __future__ import annotations

import hashlib
import logging
import math
import re
from collections import Counter

from app.core.config import Settings

logger = logging.getLogger("teamvault.embeddings")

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
    """Tokenize text into lowercase alphanumeric terms excluding common stopwords."""
    tokens = _TOKEN_RE.findall(text.lower())
    return [t for t in tokens if t not in _STOPWORDS] or tokens


def deterministic_dense_embedding(text: str, dim: int = 1536) -> list[float]:
    """Generate a deterministic L2-normalized dense embedding using hashed n-gram projections."""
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
    """Build deterministic sparse BM25-weighted token indices and values."""
    tokens = tokenize(text)
    if not tokens:
        return [], []
    counts = Counter(tokens)
    bucket_weights: dict[int, float] = {}
    for tok, tf in counts.items():
        digest = hashlib.blake2b(tok.encode("utf-8"), digest_size=8).digest()
        bucket = int.from_bytes(digest[:4], "little") % 200_000
        # BM25-like sublinear TF weight
        weight = (tf * 2.2) / (tf + 1.2)
        bucket_weights[bucket] = bucket_weights.get(bucket, 0.0) + weight

    sorted_items = sorted(bucket_weights.items())
    return [k for k, _ in sorted_items], [v for _, v in sorted_items]


def _has_embedding_api_key(settings: Settings) -> bool:
    if settings.environment == "test":
        return False
    model = settings.embedding_model.lower()
    if "gemini" in model:
        return bool(settings.gemini_api_key)
    return bool(settings.openai_api_key)


async def embed_query(
    text: str, settings: Settings
) -> tuple[list[float], list[int], list[float]]:
    """Return `(dense_vector, sparse_indices, sparse_values)` for a query string."""
    sparse_indices, sparse_values = deterministic_sparse_bm25(text)
    if _has_embedding_api_key(settings):
        try:
            import litellm

            resp = await litellm.aembedding(model=settings.embedding_model, input=[text])
            dense = list(resp.data[0]["embedding"])
            if len(dense) == settings.qdrant_dense_dim:
                return dense, sparse_indices, sparse_values
        except Exception as exc:  # noqa: BLE001
            logger.debug("Embedding API fallback activated: %s", exc)

    dense = deterministic_dense_embedding(text, dim=settings.qdrant_dense_dim)
    return dense, sparse_indices, sparse_values
