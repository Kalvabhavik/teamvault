"""End-to-end permission-aware CRAG + Hybrid GraphRAG Q&A SSE orchestrator."""

from __future__ import annotations

import asyncio
import time
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

from app.core.telemetry import new_trace_id
from app.dependencies import ServiceContainer
from app.schemas.qa import (
    CitationOut,
    CitationsEventPayload,
    CRAGMetaOut,
    DoneEventPayload,
    LockedDocumentOut,
    LockedDocumentsEventPayload,
    QAQueryRequest,
    StatusEventPayload,
    TokenEventPayload,
)
from app.services.crag import grade_retrieval
from app.services.decomposer import decompose_query
from app.services.embeddings import embed_query
from app.services.pep import PolicyEnforcementPoint
from app.services.reranker import rerank_chunks
from app.services.synthesizer import stream_answer_tokens


async def _retrieve_allowed_candidates(
    *,
    container: ServiceContainer,
    team_id: UUID,
    allowed_doc_ids: list[UUID],
    sub_queries: list[str],
    entity_terms: list[str],
    limit_per_query: int,
) -> list[dict[str, Any]]:
    if not allowed_doc_ids:
        return []

    async def _search_qdrant_subquery(sq: str) -> list[dict[str, Any]]:
        dense, sp_idx, sp_val = await embed_query(sq, container.settings)
        return await container.qdrant.hybrid_search(
            team_id=team_id,
            allowed_doc_ids=allowed_doc_ids,
            dense_vector=dense,
            sparse_indices=sp_idx,
            sparse_values=sp_val,
            limit=limit_per_query,
        )

    qdrant_tasks = [_search_qdrant_subquery(sq) for sq in sub_queries]
    neo4j_task = container.neo4j.search_graph_facts(
        team_id=team_id,
        allowed_doc_ids=allowed_doc_ids,
        entity_terms=entity_terms,
        limit=10,
    )
    all_batches = await asyncio.gather(*qdrant_tasks, neo4j_task)
    merged: list[dict[str, Any]] = []
    for batch in all_batches:
        merged.extend(batch)
    return merged


async def _probe_locked_doc_ids(
    *,
    container: ServiceContainer,
    team_id: UUID,
    query: str,
    allowed_doc_ids: list[UUID],
) -> list[UUID]:
    dense, sp_idx, sp_val = await embed_query(query, container.settings)
    return await container.qdrant.discovery_probe(
        team_id=team_id,
        excluded_doc_ids=allowed_doc_ids,
        dense_vector=dense,
        sparse_indices=sp_idx,
        sparse_values=sp_val,
        score_threshold=container.settings.discovery_score_threshold,
        limit=10,
    )


async def run_qa_sse_pipeline(
    *,
    request_body: QAQueryRequest,
    user: dict[str, Any],
    container: ServiceContainer,
) -> AsyncIterator[tuple[str, dict[str, Any]]]:
    """Execute full permission-aware CRAG + GraphRAG pipeline and yield `(event, payload)`."""
    start_ms = time.monotonic()
    trace_id = new_trace_id()
    query_id = str(uuid4())
    user_id: UUID = user["id"]
    team_id: UUID = request_body.team_id
    settings = container.settings
    pep = PolicyEnforcementPoint(
        postgres=container.postgres,
        openfga=container.openfga,
        perm_cache=container.perm_cache,
    )

    with container.langfuse.trace_qa(
        trace_id=trace_id,
        user_id=str(user_id),
        team_id=str(team_id),
        query=request_body.query,
    ) as trace_meta:
        try:
            # 1. Decompose query
            yield (
                "status",
                StatusEventPayload(
                    stage="decomposing",
                    message="Decomposing query into sub-queries and graph entities...",
                ).model_dump(mode="json"),
            )
            sub_queries, entity_terms = await decompose_query(request_body.query, settings)

            # 2. Policy Enforcement Point (PEP) - OpenFGA ListObjects + Postgres team scope
            yield (
                "status",
                StatusEventPayload(
                    stage="authorizing",
                    message="Checking OpenFGA document permissions...",
                ).model_dump(mode="json"),
            )
            allowed_doc_ids = await pep.get_allowed_doc_ids(team_id=team_id, user_id=user_id)
            allowed_set = set(allowed_doc_ids)

            # 3. Parallel Path A (Allowed Hybrid + GraphRAG) & Path B (Locked Discovery Probe)
            yield (
                "status",
                StatusEventPayload(
                    stage="retrieving",
                    message="Searching authorized Qdrant hybrid vectors and Neo4j knowledge graph...",
                ).model_dump(mode="json"),
            )
            raw_candidates, discovered_doc_ids = await asyncio.gather(
                _retrieve_allowed_candidates(
                    container=container,
                    team_id=team_id,
                    allowed_doc_ids=allowed_doc_ids,
                    sub_queries=sub_queries,
                    entity_terms=entity_terms,
                    limit_per_query=max(request_body.top_k * 2, 10),
                ),
                _probe_locked_doc_ids(
                    container=container,
                    team_id=team_id,
                    query=request_body.query,
                    allowed_doc_ids=allowed_doc_ids,
                ),
            )

            # Live PEP Check on every retrieved chunk BEFORE reranker/CRAG/LLM
            verified_chunks = await pep.verify_retrieved_chunks(
                team_id=team_id,
                user_id=user_id,
                allowed_doc_ids=allowed_set,
                chunks=raw_candidates,
            )
            retrieved_count = len(verified_chunks)

            # Resolve safe metadata ONLY for discoverable locked documents
            locked_docs: list[LockedDocumentOut] = await pep.resolve_locked_documents_metadata(
                team_id=team_id,
                user_id=user_id,
                discovered_doc_ids=discovered_doc_ids,
                allowed_doc_ids=allowed_set,
            )

            # 4. Rerank
            yield (
                "status",
                StatusEventPayload(
                    stage="reranking",
                    message="Reranking authorized context chunks...",
                ).model_dump(mode="json"),
            )
            reranked_chunks = await rerank_chunks(
                query=request_body.query,
                chunks=verified_chunks,
                top_k=request_body.top_k,
                settings=settings,
            )

            # 5. CRAG Grading (+ optional single rewrite)
            yield (
                "status",
                StatusEventPayload(
                    stage="grading",
                    message="Grading retrieval sufficiency with CRAG...",
                ).model_dump(mode="json"),
            )
            grade, rewritten_query = await grade_retrieval(
                query=request_body.query,
                chunks=reranked_chunks,
                settings=settings,
                allow_rewrite=True,
            )

            if grade == "AMBIGUOUS" and rewritten_query:
                yield (
                    "status",
                    StatusEventPayload(
                        stage="rewriting",
                        message="Rewriting ambiguous query and re-searching authorized sources...",
                    ).model_dump(mode="json"),
                )
                rw_sub_queries, rw_entities = await decompose_query(rewritten_query, settings)
                rw_raw = await _retrieve_allowed_candidates(
                    container=container,
                    team_id=team_id,
                    allowed_doc_ids=allowed_doc_ids,
                    sub_queries=rw_sub_queries,
                    entity_terms=rw_entities,
                    limit_per_query=max(request_body.top_k * 2, 10),
                )
                rw_verified = await pep.verify_retrieved_chunks(
                    team_id=team_id,
                    user_id=user_id,
                    allowed_doc_ids=allowed_set,
                    chunks=rw_raw,
                )
                combined_verified = verified_chunks + rw_verified
                retrieved_count = len(combined_verified)
                reranked_chunks = await rerank_chunks(
                    query=rewritten_query,
                    chunks=combined_verified,
                    top_k=request_body.top_k,
                    settings=settings,
                )
                grade, _ = await grade_retrieval(
                    query=rewritten_query,
                    chunks=reranked_chunks,
                    settings=settings,
                    allow_rewrite=False,
                )

            # 6. Synthesize grounded answer tokens (NEVER touches locked private chunks)
            yield (
                "status",
                StatusEventPayload(
                    stage="synthesizing",
                    message="Synthesizing grounded answer with inline citations...",
                ).model_dump(mode="json"),
            )
            async for token_text in stream_answer_tokens(
                query=request_body.query,
                chunks=reranked_chunks,
                grade=grade,
                locked_count=len(locked_docs),
                settings=settings,
                history=request_body.history,
                llm_limiter=container.llm_limiter,
            ):
                yield (
                    "token",
                    TokenEventPayload(text=token_text).model_dump(mode="json"),
                )

            # 7. Citations
            citations = [
                CitationOut(
                    doc_id=str(ch["doc_id"]),
                    title=str(ch.get("title") or "Document"),
                    chunk_id=str(ch["chunk_id"]),
                    page_number=int(ch.get("page_number") or 1),
                    section_title=str(ch.get("section_title") or "General"),
                    snippet=str(ch.get("text") or "")[:360],
                    score=float(ch.get("score") or 0.0),
                )
                for ch in reranked_chunks
            ]
            yield (
                "citations",
                CitationsEventPayload(citations=citations).model_dump(mode="json"),
            )

            # 8. Locked Documents (metadata only)
            yield (
                "locked_documents",
                LockedDocumentsEventPayload(locked_documents=locked_docs).model_dump(mode="json"),
            )

            # 9. CRAG Meta
            latency_ms = max(1, int((time.monotonic() - start_ms) * 1000))
            crag_meta = CRAGMetaOut(
                grade=grade,
                rewritten_query=rewritten_query,
                allowed_doc_count=len(allowed_doc_ids),
                retrieved_chunk_count=retrieved_count,
                reranked_chunk_count=len(reranked_chunks),
                latency_ms=latency_ms,
                trace_id=trace_id,
            )
            trace_meta.update(crag_meta.model_dump(mode="json"))
            yield ("crag_meta", crag_meta.model_dump(mode="json"))

            # 10. Done
            yield (
                "done",
                DoneEventPayload(
                    query_id=query_id,
                    finished_at=datetime.now(UTC),
                ).model_dump(mode="json"),
            )
        except Exception as exc:  # noqa: BLE001
            yield (
                "error",
                {
                    "code": "INTERNAL_ERROR",
                    "message": str(exc) or "Q&A pipeline failed unexpectedly.",
                },
            )
