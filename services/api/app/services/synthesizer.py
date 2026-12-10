"""Grounded answer synthesis via LiteLLM streaming with clean offline fallback."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from typing import Any

from app.core.config import Settings
from app.schemas.qa import CRAGGrade

logger = logging.getLogger("teamrag.synthesizer")


def _has_llm_key(settings: Settings) -> bool:
    if settings.environment == "test":
        return False
    return bool(settings.openai_api_key or settings.gemini_api_key or settings.anthropic_api_key)


def _chunk_words_for_stream(text: str, words_per_chunk: int = 5) -> list[str]:
    words = text.split(" ")
    chunks: list[str] = []
    for i in range(0, len(words), words_per_chunk):
        piece = " ".join(words[i : i + words_per_chunk])
        if i + words_per_chunk < len(words):
            piece += " "
        chunks.append(piece)
    return chunks


def _build_offline_answer(
    *,
    query: str,
    chunks: list[dict[str, Any]],
    grade: CRAGGrade,
    locked_count: int,
) -> str:
    if grade == "INSUFFICIENT" or not chunks:
        base = (
            "I could not find sufficient authorized evidence in your accessible team documents "
            f"to answer: \"{query}\"."
        )
        if locked_count > 0:
            base += (
                f" However, {locked_count} restricted document(s) matched your query — "
                "you can request permission using the Locked Private Documents card below."
            )
        return base

    sentences: list[str] = ["Based on the authorized team documents:"]
    for idx, chunk in enumerate(chunks[:4], start=1):
        snippet = " ".join(str(chunk.get("text") or "").split())
        if len(snippet) > 220:
            snippet = snippet[:217].rstrip() + "..."
        title = str(chunk.get("title") or "Document")
        page = int(chunk.get("page_number") or 1)
        sentences.append(f"- {snippet} [{idx}] ({title}, p.{page})")

    if locked_count > 0:
        sentences.append(
            f"Note: {locked_count} additional restricted document(s) require owner approval before their contents can be included."
        )
    return "\n".join(sentences)


async def stream_answer_tokens(
    *,
    query: str,
    chunks: list[dict[str, Any]],
    grade: CRAGGrade,
    locked_count: int,
    settings: Settings,
) -> AsyncIterator[str]:
    """Stream grounded synthesis tokens strictly from PEP-verified chunks."""
    if grade == "INSUFFICIENT" or not chunks:
        offline = _build_offline_answer(
            query=query, chunks=[], grade="INSUFFICIENT", locked_count=locked_count
        )
        for part in _chunk_words_for_stream(offline):
            yield part
        return

    if _has_llm_key(settings):
        try:
            import litellm

            context_blocks = "\n\n".join(
                f"[{idx}] Title: {c.get('title', 'Document')} | Section: {c.get('section_title', 'General')} | Page: {c.get('page_number', 1)}\n"
                f"{c.get('text', '')}"
                for idx, c in enumerate(chunks, start=1)
            )
            system_prompt = (
                "You are Team-RAG, a strict zero-hallucination assistant. Answer the user's question "
                "using ONLY the authorized context excerpts below. Cite sources inline as [1], [2], etc. "
                "If the excerpts do not fully answer the question, state the gap explicitly."
            )
            user_prompt = f"Question: {query}\n\nAuthorized Context:\n{context_blocks}"
            stream = await litellm.acompletion(
                model=settings.litellm_model,
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                temperature=0.1,
                stream=True,
            )
            emitted = False
            async for part in stream:
                delta = part.choices[0].delta.content if part.choices else None
                if delta:
                    emitted = True
                    yield str(delta)
            if emitted:
                return
        except Exception as exc:  # noqa: BLE001
            logger.debug("LiteLLM streaming fallback activated: %s", exc)

    offline = _build_offline_answer(
        query=query, chunks=chunks, grade=grade, locked_count=locked_count
    )
    for part in _chunk_words_for_stream(offline):
        yield part
        await asyncio.sleep(0)
