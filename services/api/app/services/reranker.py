"""Two-stage retrieval reranker with Cohere/LiteLLM support and offline cross-score fallback."""

from __future__ import annotations

import logging
from typing import Any

from app.core.config import Settings
from app.services.embeddings import tokenize

logger = logging.getLogger("teamvault.reranker")


def _lexical_cross_score(query: str, chunk: dict[str, Any]) -> float:
    q_tokens = tokenize(query)
    if not q_tokens:
        return float(chunk.get("score") or 0.0)
    q_set = set(q_tokens)

    body_text = f"{chunk.get('title', '')} {chunk.get('section_title', '')} {chunk.get('text', '')}"
    c_tokens = tokenize(body_text)
    c_set = set(c_tokens)
    overlap = len(q_set & c_set) / len(q_set)

    # Bigram boost for exact phrase alignment
    q_bigrams = {f"{q_tokens[i]}_{q_tokens[i + 1]}" for i in range(len(q_tokens) - 1)}
    c_bigrams = {f"{c_tokens[i]}_{c_tokens[i + 1]}" for i in range(len(c_tokens) - 1)}
    bigram_overlap = (len(q_bigrams & c_bigrams) / len(q_bigrams)) if q_bigrams else 0.0

    base_score = min(1.0, max(0.0, float(chunk.get("score") or 0.0)))
    combined = 0.40 * base_score + 0.45 * overlap + 0.15 * bigram_overlap
    return round(min(1.0, combined), 4)


async def rerank_chunks(
    *,
    query: str,
    chunks: list[dict[str, Any]],
    top_k: int,
    settings: Settings,
) -> list[dict[str, Any]]:
    """Deduplicate and rerank PEP-verified chunks down to `top_k`."""
    if not chunks:
        return []

    # Deduplicate by (doc_id, chunk_id), keeping highest base score
    deduped: dict[tuple[str, str], dict[str, Any]] = {}
    for ch in chunks:
        key = (str(ch.get("doc_id", "")), str(ch.get("chunk_id", "")))
        existing = deduped.get(key)
        if existing is None or float(ch.get("score") or 0.0) > float(existing.get("score") or 0.0):
            deduped[key] = dict(ch)

    unique_chunks = list(deduped.values())

    if settings.cohere_api_key and settings.environment != "test":
        try:
            import litellm

            docs = [str(c.get("text") or "") for c in unique_chunks]
            resp = await litellm.arerank(
                model="cohere/rerank-v3.5",
                query=query,
                documents=docs,
                top_n=min(top_k, len(docs)),
            )
            reranked: list[dict[str, Any]] = []
            for item in resp.results:
                idx = int(item["index"])
                ch = dict(unique_chunks[idx])
                ch["score"] = round(float(item["relevance_score"]), 4)
                reranked.append(ch)
            return reranked
        except Exception as exc:  # noqa: BLE001
            logger.debug("Cohere reranker fallback activated: %s", exc)

    for ch in unique_chunks:
        ch["score"] = _lexical_cross_score(query, ch)

    unique_chunks.sort(key=lambda c: float(c.get("score") or 0.0), reverse=True)
    return unique_chunks[:top_k]
