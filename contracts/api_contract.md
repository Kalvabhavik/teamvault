# Team-RAG Shared API & SSE Contract (Phase 2–5)

This document is the single source of truth alongside `contracts/openapi_contract.yaml` so `backend-rag` (`services/api`) and `frontend-ui` (`apps/web`) can build in parallel without interface drift.

---

## 1. Conventions & Error Envelope

- **Base URL:** `http://localhost:8000/api/v1`
- **Authentication:** `Authorization: Bearer <jwt_token>` on all endpoints except `/auth/register` and `/auth/login`.
  - Note for browser `EventSource`: `GET /api/v1/notifications/stream` also accepts `?token=<jwt>` if `Authorization` headers cannot be set by native `EventSource`, or frontend can use `fetch` + `ReadableStream` with `Authorization` header.
- **Standard Error JSON Envelope:**
  ```json
  {
    "error": {
      "code": "FORBIDDEN",
      "message": "Only the document owner may change visibility.",
      "details": {}
    }
  }
  ```
  - Error codes: `VALIDATION_ERROR` (422), `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `RATE_LIMITED` (429), `INTERNAL_ERROR` (500).

---

## 2. Auth & Teams Endpoints

### `POST /api/v1/auth/register` (201)
Request:
```json
{
  "email": "alice@college.edu",
  "password": "strong-password",
  "display_name": "Alice"
}
```
Response (`201 Created`):
```json
{
  "access_token": "<jwt>",
  "token_type": "bearer",
  "user": {
    "id": "uuid",
    "email": "alice@college.edu",
    "display_name": "Alice",
    "created_at": "2026-12-11T00:00:00Z"
  }
}
```

### `POST /api/v1/auth/login` (200)
Request: `{"email": "alice@college.edu", "password": "strong-password"}`
Response (`200 OK`): Same `AuthResponse` shape as `/register`.

### `GET /api/v1/auth/me` (200)
Response (`200 OK`): `UserOut` object.

### `GET /api/v1/teams` (200)
Response:
```json
{
  "teams": [
    {
      "id": "uuid",
      "name": "CS-301 Distributed Systems",
      "slug": "cs-301-dist-sys",
      "role": "admin",
      "created_at": "2026-12-11T00:00:00Z"
    }
  ]
}
```

### `POST /api/v1/teams` (201)
Request: `{"name": "CS-301 Distributed Systems", "slug": "cs-301-dist-sys"}` (`slug` optional; auto-slugified if omitted).
Response (`201 Created`): `TeamOut` (caller is added as `admin` in Postgres and OpenFGA `team:<id>#admin@user:<uid>`).

### `POST /api/v1/teams/{id}/members` (201)
Request: `{"email": "bob@college.edu", "role": "member"}` (`role`: `"admin"` | `"member"`).
Response (`201 Created`):
```json
{
  "team_id": "uuid",
  "user_id": "uuid",
  "email": "bob@college.edu",
  "display_name": "Bob",
  "role": "member"
}
```

---

## 3. Documents Endpoints

### `POST /api/v1/documents/upload` (202)
- Content-Type: `multipart/form-data`
- Form fields:
  - `file`: binary (PDF, DOCX, MD, TXT)
  - `team_id`: UUID string
  - `title`: optional string (defaults to filename)
  - `visibility`: `"public"` | `"private"`
  - `discoverable`: boolean (`false` default; meaningful when `visibility="private"`)
- Response (`202 Accepted`): `DocumentOut` + `"deduplicated": false | true`.

### `GET /api/v1/documents` (200)
- Query params: `team_id` (required UUID), `visibility` (optional), `status` (optional), `limit` (default 50), `offset` (default 0).
- Security rule: returns documents the caller can view (`public`, owned by caller, or `approved_viewer`), plus safe metadata (`id`, `title`, `owner_name`, `visibility`, `discoverable`, `status`) for `private` + `discoverable=true` documents in the team. Non-discoverable unauthorized private documents are **never** returned.
- Response: `{"documents": [DocumentOut], "total": 12}`

### `PATCH /api/v1/documents/{id}/visibility` (200)
- Owner only.
- Request: `{"visibility": "private", "discoverable": true}`
- Response (`200 OK`): Updated `DocumentOut`. Backend updates PostgreSQL, OpenFGA (`public_viewer` tuple add/delete), Qdrant payload, and Neo4j edge metadata.

### `GET /api/v1/documents/{id}/status` (200)
- Response (`200 OK`):
```json
{
  "id": "uuid",
  "status": "READY",
  "page_count": 14,
  "chunk_count": 42,
  "error_message": null,
  "updated_at": "2026-12-11T00:01:00Z"
}
```

---

## 4. Q&A Streaming Endpoint (SSE)

### `POST /api/v1/qa/query`
- Request:
  ```json
  {
    "team_id": "uuid",
    "query": "What is our database failover RTO and escalation contact?",
    "top_k": 6
  }
  ```
- Response: `200 OK`, `Content-Type: text/event-stream; charset=utf-8`
- **Zero-Leakage Invariant:** Locked private document chunks are discarded at the Python PEP before reranking/CRAG/LLM synthesis. Only `{doc_id, title, owner_id, owner_name, request_status}` is emitted in `locked_documents`.

#### Exact SSE Event Sequence

1. **`event: status`** (emitted as pipeline stages progress)
   ```text
   event: status
   data: {"stage": "authorizing", "message": "Checking OpenFGA document permissions..."}
   ```
   Valid `stage` values: `"decomposing"`, `"authorizing"`, `"retrieving"`, `"reranking"`, `"grading"`, `"rewriting"`, `"synthesizing"`.

2. **`event: token`** (streamed incrementally during synthesis)
   ```text
   event: token
   data: {"text": "According to the SRE Runbook [1], "}
   ```

3. **`event: citations`** (emitted once before `done`)
   ```text
   event: citations
   data: {"citations": [{"doc_id": "uuid", "title": "SRE Runbook", "chunk_id": "chunk-uuid", "page_number": 4, "section_title": "Failover", "snippet": "Target RTO is 15 minutes...", "score": 0.94}]}
   ```

4. **`event: locked_documents`** (emitted once; empty array `[]` if none matched)
   ```text
   event: locked_documents
   data: {"locked_documents": [{"doc_id": "uuid", "title": "On-Call Escalation Matrix", "owner_id": "uuid", "owner_name": "Alice", "request_status": "NONE"}]}
   ```
   `request_status` enum: `"NONE"` | `"PENDING"` | `"APPROVED"` | `"DENIED"`.

5. **`event: crag_meta`** (emitted once with CRAG grading & telemetry)
   ```text
   event: crag_meta
   data: {"grade": "CORRECT", "rewritten_query": null, "allowed_doc_count": 3, "retrieved_chunk_count": 14, "reranked_chunk_count": 6, "latency_ms": 812, "trace_id": "lf-trace-123"}
   ```
   `grade` enum: `"CORRECT"` | `"AMBIGUOUS"` | `"INSUFFICIENT"`.

6. **`event: done`** (final terminal event)
   ```text
   event: done
   data: {"query_id": "uuid", "finished_at": "2026-12-11T00:02:00Z"}
   ```

7. **`event: error`** (only if an unrecoverable error occurs mid-stream)
   ```text
   event: error
   data: {"code": "INTERNAL_ERROR", "message": "LLM upstream timeout"}
   ```

---

## 5. Access Requests, Approvals & Live Notifications

### `POST /api/v1/access-requests` (201 or 200)
- Request: `{"doc_id": "uuid", "reason": "Need escalation contacts for lab project"}`
- Deduplication: If a `PENDING` request already exists for `(doc_id, requester_id)`, returns `200 OK` with that existing request instead of creating a duplicate.
- If the document is non-discoverable (`discoverable=false`), returns `404 NOT_FOUND` so existence is not leaked.
- Side effect: Publishes `access_request_created` to the owner's Redis Pub/Sub channel.

### `GET /api/v1/access-requests/inbox` (200)
- Optional query params: `team_id`, `status` (`PENDING` | `APPROVED` | `DENIED` | `EXPIRED` | `REVOKED`).
- Response: `{"requests": [AccessRequestOut]}` where caller is `owner_id`.

### `GET /api/v1/access-requests/sent` (200)
- Optional query params: `team_id`, `status`.
- Response: `{"requests": [AccessRequestOut]}` where caller is `requester_id`.

### `POST /api/v1/access-requests/{id}/decide` (200)
- Owner only. Request must currently be `PENDING` (returns `409 CONFLICT` otherwise).
- Request:
  ```json
  {
    "decision": "approve",
    "expires_in_hours": 168
  }
  ```
  - `decision`: `"approve"` | `"deny"`
  - `expires_in_hours`: positive integer (e.g., `168` for 7 days) or `null`/omitted for permanent access.
- Side effects on `"approve"`:
  1. Updates PostgreSQL `access_requests` (`status='APPROVED'`, `expires_at`, `decided_at`).
  2. Writes OpenFGA tuple `(user:<requester_id>, approved_viewer, document:<doc_id>)` (with `non_expired_grant` condition if `expires_in_hours` is set).
  3. Publishes `access_request_decided` to the requester's Redis Pub/Sub channel so the UI can immediately re-run the blocked Q&A query.

### `GET /api/v1/notifications/stream` (SSE)
- Streams real-time events for the authenticated user (`user:<id>`):
  - `event: connected` -> `{"user_id": "uuid"}`
  - `event: access_request_created` -> `{"request_id": "uuid", "doc_id": "uuid", "doc_title": "...", "requester_id": "uuid", "requester_name": "...", "reason": "...", "created_at": "..."}`
  - `event: access_request_decided` -> `{"request_id": "uuid", "doc_id": "uuid", "doc_title": "...", "status": "APPROVED" | "DENIED", "expires_at": "...|null", "decided_at": "..."}`
  - `event: document_status_changed` -> `{"doc_id": "uuid", "status": "INDEXING" | "READY" | "FAILED", "page_count": 12, "error_message": null}`
  - `event: heartbeat` -> `{"ts": "2026-12-11T00:02:30Z"}`
