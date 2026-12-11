"""Query Decomposer breaking complex prompts into sub-queries and graph entity terms."""

from __future__ import annotations

import json
import logging
import re
from typing import Any

from app.core.config import Settings
from app.core.llm_provider import has_llm_key, resolve_llm_model_and_key
from app.services.embeddings import tokenize

logger = logging.getLogger("teamvault.decomposer")

_SPLIT_RE = re.compile(r"(?:\s+and\s+|\s*;\s*|\?\s+)", re.IGNORECASE)


def _heuristic_decompose(query: str) -> tuple[list[str], list[str]]:
    parts = [p.strip(" ?.") for p in _SPLIT_RE.split(query.strip()) if len(p.strip()) >= 4]
    sub_queries = [query.strip()]
    for p in parts:
        if p.lower() != query.strip().lower() and p not in sub_queries:
            sub_queries.append(p)
        if len(sub_queries) >= 3:
            break
    entity_terms = list(dict.fromkeys(tokenize(query)))[:10]
    return sub_queries, entity_terms


async def decompose_query(query: str, settings: Settings) -> tuple[list[str], list[str]]:
    """Decompose a user query into 1-3 focused sub-queries and entity search terms."""
    if not has_llm_key(settings) or len(query.split()) < 8:
        return _heuristic_decompose(query)

    try:
        import litellm

        model_name, api_key = resolve_llm_model_and_key(settings, fast=True)
        kwargs: dict[str, Any] = {
            "model": model_name,
            "messages": [
                {
                    "role": "system",
                    "content": (
                        "Decompose the user's question into up to 3 focused search sub-queries "
                        "and up to 8 key entity/concept terms. Respond strictly as JSON: "
                        '{"sub_queries": ["..."], "entity_terms": ["..."]}.'
                    ),
                },
                {"role": "user", "content": query},
            ],
            "temperature": 0.0,
            "max_tokens": 200,
        }
        if api_key:
            kwargs["api_key"] = api_key
        resp = await litellm.acompletion(**kwargs)
        content = resp.choices[0].message.content or ""
        parsed = json.loads(content)
        sub_queries = [str(s).strip() for s in parsed.get("sub_queries", []) if str(s).strip()]
        entity_terms = [str(t).strip() for t in parsed.get("entity_terms", []) if str(t).strip()]
        if sub_queries:
            if query.strip() not in sub_queries:
                sub_queries.insert(0, query.strip())
            return sub_queries[:3], (entity_terms or list(dict.fromkeys(tokenize(query))))[:10]
    except Exception as exc:  # noqa: BLE001
        logger.debug("Query decomposer LLM fallback activated: %s", exc)

    return _heuristic_decompose(query)
