"""Async Neo4j Knowledge Graph client for permission-filtered GraphRAG."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from neo4j import AsyncDriver, AsyncGraphDatabase

from app.core.config import Settings


class Neo4jStore:
    """Async Neo4j store enforcing strict per-edge doc_id + team_id authorization filters."""

    def __init__(self, settings: Settings) -> None:
        self._uri = settings.neo4j_uri
        self._auth = (settings.neo4j_user, settings.neo4j_password)
        self._driver: AsyncDriver | None = None

    async def open(self) -> None:
        if self._driver is None:
            self._driver = AsyncGraphDatabase.driver(self._uri, auth=self._auth)

    async def close(self) -> None:
        if self._driver is not None:
            await self._driver.close()
            self._driver = None

    def _get_driver(self) -> AsyncDriver:
        if self._driver is None:
            self._driver = AsyncGraphDatabase.driver(self._uri, auth=self._auth)
        return self._driver

    async def search_graph_facts(
        self,
        *,
        team_id: UUID,
        allowed_doc_ids: list[UUID],
        entity_terms: list[str],
        limit: int = 10,
    ) -> list[dict[str, Any]]:
        """Traverse :RELATES_TO edges strictly filtered by allowed_doc_ids and team_id.

        Security invariant: never matches standalone :Entity nodes without an incident
        :RELATES_TO edge passing `r.doc_id IN $allowed_doc_ids AND r.team_id = $team_id`.
        """
        if not allowed_doc_ids:
            return []

        normalized_terms = [t.strip().lower() for t in entity_terms if t.strip()]
        cypher = """
        MATCH (src:Entity)-[r:RELATES_TO]->(dst:Entity)
        WHERE r.doc_id IN $allowed_doc_ids
          AND r.team_id = $team_id
          AND (
            size($entity_terms) = 0
            OR any(term IN $entity_terms WHERE
                 toLower(src.name) CONTAINS term
                 OR toLower(dst.name) CONTAINS term
                 OR toLower(r.type) CONTAINS term)
          )
        RETURN src.name AS source_name,
               coalesce(src.type, 'Entity') AS source_type,
               r.type AS relation_type,
               dst.name AS target_name,
               coalesce(dst.type, 'Entity') AS target_type,
               r.doc_id AS doc_id,
               coalesce(r.page_number, 1) AS page_number,
               coalesce(r.section_title, 'Knowledge Graph') AS section_title,
               coalesce(r.evidence, '') AS evidence
        LIMIT $limit
        """
        driver = self._get_driver()
        facts: list[dict[str, Any]] = []
        async with driver.session() as session:
            result = await session.run(
                cypher,
                allowed_doc_ids=[str(d) for d in allowed_doc_ids],
                team_id=str(team_id),
                entity_terms=normalized_terms,
                limit=limit,
            )
            records = await result.data()
            for idx, rec in enumerate(records):
                triple_text = (
                    f"{rec['source_name']} ({rec['source_type']}) "
                    f"-[{rec['relation_type']}]-> "
                    f"{rec['target_name']} ({rec['target_type']})"
                )
                if rec.get("evidence"):
                    triple_text = f"{triple_text}. Evidence: {rec['evidence']}"
                facts.append(
                    {
                        "chunk_id": f"graph-{rec['doc_id']}-{idx}",
                        "doc_id": str(rec["doc_id"]),
                        "team_id": str(team_id),
                        "title": "Knowledge Graph Fact",
                        "page_number": int(rec.get("page_number") or 1),
                        "section_title": str(rec.get("section_title") or "Knowledge Graph"),
                        "text": triple_text,
                        "score": 0.72,
                        "source": "neo4j",
                    }
                )
        return facts

    async def update_document_visibility(self, *, doc_id: UUID, visibility: str) -> None:
        driver = self._get_driver()
        cypher = """
        MATCH ()-[r:RELATES_TO]->()
        WHERE r.doc_id = $doc_id
        SET r.visibility = $visibility
        """
        async with driver.session() as session:
            await session.run(cypher, doc_id=str(doc_id), visibility=visibility)
