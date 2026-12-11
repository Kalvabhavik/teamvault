"""Corrective RAG (CRAG) retrieval grader and single-pass query rewriter."""

from __future__ import annotations

import json
import logging
from typing import Any

from app.core.config import Settings
from app.core.llm_provider import has_llm_key, resolve_llm_model_and_key
from app.schemas.qa import CRAGGrade
from app.services.embeddings import tokenize

logger = logging.getLogger("teamvault.crag")


def _rewrite_query_offline(query: str, chunks: list[dict[str, Any]]) -> str:
    tokens = tokenize(query)
    if not tokens:
        return query
    section_hints = [
        str(c.get("section_title", "")).strip()
        for c in chunks[:2]
        if c.get("section_title") and str(c.get("section_title")).lower() not in {"general", "knowledge graph"}
    ]
    base = " ".join(tokens)
    if section_hints:
        return f"{base} {section_hints[0]}"
    return f"{base} details specification"


async def grade_retrieval(
    *,
    query: str,
    chunks: list[dict[str, Any]],
    settings: Settings,
    allow_rewrite: bool = True,
) -> tuple[CRAGGrade, str | None]:
    """Grade retrieved evidence as CORRECT, AMBIGUOUS (+ rewrite), or INSUFFICIENT."""
    if not chunks:
        return "INSUFFICIENT", None

    if has_llm_key(settings):
        try:
            import litellm

            model_name, api_key = resolve_llm_model_and_key(settings, fast=True)
            preview = "\n---\n".join(
                f"[{i + 1}] {c.get('title', 'Doc')} (p.{c.get('page_number', 1)}): "
                f"{str(c.get('text', ''))[:400]}"
                for i, c in enumerate(chunks[:4])
            )
            kwargs: dict[str, Any] = {
                "model": model_name,
                "messages": [
                    {
                        "role": "system",
                        "content": (
                            "You are a CRAG retrieval relevance grader. Given a question and retrieved "
                            "excerpts, classify relevance as CORRECT, AMBIGUOUS, or INSUFFICIENT. "
                            "If AMBIGUOUS, provide a sharper rewritten_query. Respond strictly in JSON: "
                            '{"grade": "CORRECT|AMBIGUOUS|INSUFFICIENT", "rewritten_query": null|"..."}.'
                        ),
                    },
                    {"role": "user", "content": f"Question: {query}\n\nExcerpts:\n{preview}"},
                ],
                "temperature": 0.0,
                "max_tokens": 120,
            }
            if api_key:
                kwargs["api_key"] = api_key
            resp = await litellm.acompletion(**kwargs)
            parsed = json.loads(resp.choices[0].message.content or "")
            grade_raw = str(parsed.get("grade", "")).upper()
            if grade_raw in {"CORRECT", "AMBIGUOUS", "INSUFFICIENT"}:
                rewritten = parsed.get("rewritten_query") if (grade_raw == "AMBIGUOUS" and allow_rewrite) else None
                return grade_raw, (str(rewritten).strip() if rewritten else None)  # type: ignore[return-value]
        except Exception as exc:  # noqa: BLE001
            logger.debug("CRAG LLM grading fallback activated: %s", exc)

    q_tokens = set(tokenize(query))
    top_score = max(float(c.get("score") or 0.0) for c in chunks)
    combined_text = " ".join(
        f"{c.get('title', '')} {c.get('section_title', '')} {c.get('text', '')}"
        for c in chunks[:4]
    )
    c_tokens = set(tokenize(combined_text))
    coverage = (len(q_tokens & c_tokens) / len(q_tokens)) if q_tokens else 0.0

    if top_score >= settings.crag_pass_threshold and coverage >= 0.30:
        return "CORRECT", None

    if allow_rewrite and (top_score >= settings.crag_ambiguous_threshold or coverage >= 0.18):
        return "AMBIGUOUS", _rewrite_query_offline(query, chunks)

    if top_score >= settings.crag_ambiguous_threshold and coverage >= 0.20:
        return "CORRECT", None

    return "INSUFFICIENT", None
