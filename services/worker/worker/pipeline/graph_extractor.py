"""Entity and relationship extraction for Neo4j GraphRAG ingestion."""

from __future__ import annotations

import json
import logging
import re
from uuid import NAMESPACE_URL, UUID, uuid5

from worker.config import WorkerSettings
from worker.pipeline.chunker import ContextualChunk

logger = logging.getLogger("teamvault.graph_extractor")

_CAPITALIZED_ENTITY_RE = re.compile(r"\b([A-Z][a-zA-Z0-9_-]{2,}(?:\s+[A-Z][a-zA-Z0-9_-]{2,})*)\b")
_STOP_ENTITIES = frozenset(
    {
        "The",
        "This",
        "That",
        "These",
        "Those",
        "Section",
        "Page",
        "Document",
        "Introduction",
        "Overview",
        "General",
        "When",
        "Where",
        "What",
        "Which",
    }
)


def _entity_id(team_id: UUID, canonical_name: str) -> str:
    return str(uuid5(NAMESPACE_URL, f"{team_id}:entity:{canonical_name.lower()}"))


def _heuristic_extract(
    *, team_id: UUID, chunks: list[ContextualChunk]
) -> tuple[list[dict], list[dict]]:
    entities_map: dict[str, dict] = {}
    relations: list[dict] = []
    seen_rels: set[tuple[str, str, str]] = set()

    for ch in chunks:
        found: list[str] = []
        for m in _CAPITALIZED_ENTITY_RE.finditer(ch.text):
            name = m.group(1).strip()
            if name in _STOP_ENTITIES or len(name) < 3:
                continue
            if name not in found:
                found.append(name)
            eid = _entity_id(team_id, name)
            if eid not in entities_map:
                entities_map[eid] = {
                    "id": eid,
                    "name": name,
                    "type": "Concept",
                }
            if len(found) >= 6:
                break

        for i in range(len(found) - 1):
            src_name = found[i]
            dst_name = found[i + 1]
            src_id = _entity_id(team_id, src_name)
            dst_id = _entity_id(team_id, dst_name)
            rel_key = (src_id, dst_id, "MENTIONED_WITH")
            if rel_key in seen_rels:
                continue
            seen_rels.add(rel_key)
            relations.append(
                {
                    "source_id": src_id,
                    "target_id": dst_id,
                    "type": "MENTIONED_WITH",
                    "page_number": ch.page_number,
                    "section_title": ch.section_title,
                    "evidence": ch.text[:240],
                }
            )
            if len(relations) >= 30:
                break
        if len(relations) >= 30:
            break

    return list(entities_map.values()), relations


async def extract_graph_triples(
    *,
    team_id: UUID,
    chunks: list[ContextualChunk],
    settings: WorkerSettings,
) -> tuple[list[dict], list[dict]]:
    """Extract entities and RELATES_TO edges via LiteLLM or deterministic NLP fallback."""
    if not chunks:
        return [], []

    has_llm = settings.environment != "test" and bool(
        settings.groq_api_key
        or settings.openai_api_key
        or settings.gemini_api_key
        or settings.anthropic_api_key
    )
    if has_llm:
        try:
            import litellm

            sample_text = "\n\n".join(
                f"(p.{c.page_number}, {c.section_title}): {c.text[:450]}" for c in chunks[:5]
            )
            model_name = settings.litellm_fast_model
            api_key: str | None = None
            lower_model = model_name.lower()
            if lower_model.startswith("groq/"):
                api_key = settings.groq_api_key or None
            elif lower_model.startswith("gemini/") and settings.gemini_api_key:
                api_key = settings.gemini_api_key
            elif (lower_model.startswith("anthropic/") or "claude" in lower_model) and settings.anthropic_api_key:
                api_key = settings.anthropic_api_key
            elif settings.openai_api_key:
                api_key = settings.openai_api_key
            elif settings.groq_api_key:
                model_name = "groq/llama-3.1-8b-instant"
                api_key = settings.groq_api_key

            kwargs: dict = {
                "model": model_name,
                "messages": [
                    {
                        "role": "system",
                        "content": (
                            "Extract key technical/organizational entities and relationships as JSON: "
                            '{"triples": [{"source": "...", "source_type": "System|Person|Policy|Concept", '
                            '"relation": "UPPER_SNAKE_CASE", "target": "...", "target_type": "...", '
                            '"page_number": 1, "section_title": "...", "evidence": "..."}]}. '
                            "Return at most 15 high-signal triples."
                        ),
                    },
                    {"role": "user", "content": sample_text},
                ],
                "temperature": 0.0,
                "max_tokens": 600,
            }
            if api_key:
                kwargs["api_key"] = api_key
            resp = await litellm.acompletion(**kwargs)
            parsed = json.loads(resp.choices[0].message.content or "")
            triples = parsed.get("triples", [])
            if isinstance(triples, list) and triples:
                entities_map: dict[str, dict] = {}
                relations: list[dict] = []
                for item in triples[:15]:
                    src = str(item.get("source", "")).strip()
                    dst = str(item.get("target", "")).strip()
                    rel = str(item.get("relation", "RELATES_TO")).strip().upper().replace(" ", "_")
                    if not src or not dst:
                        continue
                    src_id = _entity_id(team_id, src)
                    dst_id = _entity_id(team_id, dst)
                    entities_map[src_id] = {
                        "id": src_id,
                        "name": src,
                        "type": str(item.get("source_type") or "Concept"),
                    }
                    entities_map[dst_id] = {
                        "id": dst_id,
                        "name": dst,
                        "type": str(item.get("target_type") or "Concept"),
                    }
                    relations.append(
                        {
                            "source_id": src_id,
                            "target_id": dst_id,
                            "type": rel or "RELATES_TO",
                            "page_number": int(item.get("page_number") or 1),
                            "section_title": str(item.get("section_title") or "General"),
                            "evidence": str(item.get("evidence") or "")[:240],
                        }
                    )
                if relations:
                    return list(entities_map.values()), relations
        except Exception as exc:  # noqa: BLE001
            logger.debug("LLM graph extraction fallback activated: %s", exc)

    return _heuristic_extract(team_id=team_id, chunks=chunks)
