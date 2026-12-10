"""Contextual chunking preserving document title, section title, and page number."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from uuid import NAMESPACE_URL, UUID, uuid5

from worker.pipeline.parser import ParsedPageSection


@dataclass(frozen=True)
class ContextualChunk:
    """A retrieval-ready chunk with deterministic UUID and prepended context header."""

    point_id: str
    chunk_id: str
    chunk_index: int
    page_number: int
    section_title: str
    text: str
    contextual_header: str
    contextual_text: str


def _split_with_overlap(text: str, *, chunk_size: int, overlap: int) -> list[str]:
    cleaned = " ".join(text.split())
    if not cleaned:
        return []
    if len(cleaned) <= chunk_size:
        return [cleaned]

    chunks: list[str] = []
    start = 0
    step = max(1, chunk_size - overlap)
    while start < len(cleaned):
        end = min(len(cleaned), start + chunk_size)
        if end < len(cleaned):
            # Prefer breaking on whitespace near the window boundary
            ws = cleaned.rfind(" ", start + step // 2, end)
            if ws > start:
                end = ws
        piece = cleaned[start:end].strip()
        if piece:
            chunks.append(piece)
        if end >= len(cleaned):
            break
        start = max(start + 1, end - overlap)
    return chunks


def build_contextual_chunks(
    *,
    doc_id: UUID,
    title: str,
    sections: list[ParsedPageSection],
    chunk_size: int = 600,
    overlap: int = 100,
) -> list[ContextualChunk]:
    """Chunk parsed sections and prepend document/section/page context headers."""
    output: list[ContextualChunk] = []
    chunk_index = 0

    for sec in sections:
        pieces = _split_with_overlap(sec.text, chunk_size=chunk_size, overlap=overlap)
        for piece in pieces:
            header = f"[Document: {title} | Section: {sec.section_title} | Page: {sec.page_number}]"
            contextual_text = f"{header}\n{piece}"
            digest = hashlib.sha256(piece.encode("utf-8")).hexdigest()[:12]
            det_uuid = str(uuid5(NAMESPACE_URL, f"{doc_id}:{chunk_index}:{digest}"))
            output.append(
                ContextualChunk(
                    point_id=det_uuid,
                    chunk_id=det_uuid,
                    chunk_index=chunk_index,
                    page_number=sec.page_number,
                    section_title=sec.section_title,
                    text=piece,
                    contextual_header=header,
                    contextual_text=contextual_text,
                )
            )
            chunk_index += 1

    return output
