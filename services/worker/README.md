# TeamVault Ingestion Worker (`services/worker`)

Asynchronous worker pool and Transactional Outbox relay for TeamVault.

## Responsibilities (Phase 2 & 3)
1. **Outbox Relay:** Poll `outbox_events` (`processed_at IS NULL`) and push events to Redis Streams (`teamvault:ingestion:stream`) with idempotency keys.
2. **Document Ingestion Pipeline:**
   - Download binary from MinIO using `file_key`
   - Write initial OpenFGA tuples (`owner` and optional `public_viewer`)
   - Parse pages & headings (PyMuPDF / Docling)
   - Generate contextual chunks, dense embeddings, and sparse BM25 representations
   - Upsert deterministically to Qdrant (`document_chunks`)
   - Extract entities & `RELATES_TO` edges to Neo4j tagged with `doc_id`, `team_id`, `visibility`
   - Update `documents.status` (`INDEXING` -> `READY` or `FAILED` -> DLQ after 3 retries)
   - Publish `document_status_changed` to Redis Pub/Sub for SSE updates

## Local Run
```bash
cd services/worker
uv sync --extra dev
uv run python -m worker.main
```
