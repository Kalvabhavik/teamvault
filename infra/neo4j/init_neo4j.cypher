// =============================================================================
// TeamVault Phase 1 Neo4j Community Schema Constraints & Indexes (Neo4j 5.x)
// Every statement is idempotent (IF NOT EXISTS) and safe on Community Edition.
// =============================================================================

// Unique entity identifier (deterministic UUID or team-scoped entity ID)
CREATE CONSTRAINT entity_id_unique IF NOT EXISTS
FOR (e:Entity) REQUIRE e.id IS UNIQUE;

// Fast tenant isolation filter on :Entity nodes
CREATE INDEX entity_team_id_idx IF NOT EXISTS
FOR (e:Entity) ON (e.team_id);

// Composite lookup by team + canonical entity name during ingestion deduplication
CREATE INDEX entity_team_name_idx IF NOT EXISTS
FOR (e:Entity) ON (e.team_id, e.name);

// Optional :Document provenance anchor node for graph cleanup on doc deletion
CREATE CONSTRAINT document_doc_id_unique IF NOT EXISTS
FOR (d:Document) REQUIRE d.doc_id IS UNIQUE;

// Critical OpenFGA PEP filter index: GraphRAG always filters edges by doc_id
CREATE INDEX rel_relates_to_doc_id_idx IF NOT EXISTS
FOR ()-[r:RELATES_TO]-() ON (r.doc_id);

// Secondary index for team + visibility provenance scans
CREATE INDEX rel_relates_to_team_vis_idx IF NOT EXISTS
FOR ()-[r:RELATES_TO]-() ON (r.team_id, r.visibility);
