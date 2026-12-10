"""Corrective RAG (CRAG) retrieval grader and single-pass query rewriter."""

from __future__ import annotations

import json
import logging
from typing import Any

from app.core.config import Settings
from app.schemas.qa import CRAGGrade
from app.services.embeddings import tokenize

logger = logging.getLogger("teamrag.crag")


def _has_llm_key(settings: Settings) -> bool:
    if settings.environment == "test":
        return False
    return bool(settings.openai_api_key or settings.gemini_api_key or settings.anthropic_api_key)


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

    if _has_llm_key(settings):
        try:
            import litellm

            preview = "\n---\n".join(
                f"[{i + 1}] {c.get('title', 'Doc')} (p.{c.get('page_number', 1)}): "
                f"{str(c.get('text', ''))[:400]}"
                for i, c in enumerate(chunks[:4])
            )
            resp = await litellm.acompletion(
                model=settings.litellm_fast_model,
                messages=[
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
                temperature=0.0,
                max_tokens=120,
            )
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
