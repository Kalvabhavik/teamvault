# TeamVault — Final Software Report, Current Architecture & Production Roadmap

**Project Name:** TeamVault *(formerly Team-RAG)*  
**Repository:** `/home/lucky/Downloads/team-Rag`  
**Status:** Feature-complete local/containerized platform with offline & fake-adapter verification passing; ready for live Docker VPS provisioning and production hardening.

---

## 1. Executive Summary & What Problem TeamVault Solves

Colleges, research labs, and engineering teams face a broken tradeoff when adopting AI assistants over internal files:

1. **The Silo Trap:** Teams keep PDFs, rubrics, and design docs scattered across Google Drive, WhatsApp threads, and local folders. Teams duplicate benchmarks because they cannot discover what another lab already proved.
2. **The AI Leakage Risk:** Standard RAG chatbots dump every document chunk into the same vector database and rely on fragile system prompts (*"don't reveal confidential files"*) to hide secrets. A single prompt-injection query easily exfiltrates private grading rubrics, API keys, or HR policies.

**TeamVault solves both problems in one platform:**
- **Zero-Leakage Access Control (`OpenFGA + PEP`):** Every file uploaded is tagged `public` or `private` (`discoverable` or `hidden`). Authorization runs deterministically *in code* before retrieval or LLM synthesis — locked private chunks **never** reach the prompt buffer or API response.
- **Permission Discovery Without Leakage:** If a teammate asks a question whose answer depends on a discoverable private file, TeamVault still streams grounded public answers and returns a separate metadata-only **Request Access** card (`doc_id`, `title`, `owner_name`). Once the owner approves (permanently or with an expiring timer via `/requests`), TeamVault automatically re-runs the query and reveals the cited answer.
- **Cross-Team Innovation Feed:** Labs publish breakthroughs on a shared feed with likes, threaded comments, and 1-click **Save to Vector DB** (`Copy-on-Adopt`) so knowledge compounds across teams safely without exposing private files.
- **Dedicated AI Chat + Any External Chatbot (`MCP`):** Members get a full-screen ChatGPT-style `/chat` workspace (persistent history, Voice Mic, Edit/Regenerate, code copy, 3 themes) **and** a **Connect MCP** dialog to use the exact same permissioned TeamVault brain inside **Claude Desktop, ChatGPT / OpenAI, and Cursor**.

---

## 2. Complete Current Software Inventory

### 2.1 Frontend (`apps/web` — `teamvault-web`, Next.js 15 App Router + TypeScript)
- **Pages (`apps/web/src/app/`):**
  - `/` (`page.tsx`): Team dashboard (readiness telemetry, quick actions, and live cross-team **Innovation Feed**).
  - `/chat` (`chat/page.tsx`): Dedicated ChatGPT-style AI workspace with left persistent Conversation History sidebar (`+ New`, search, rename, delete), Web Speech API **Voice Mic**, Stop/Copy/Edit/Regenerate, `CodeBlockCard` copy buttons, `[1]` Citation Drawer, and Request Access cards.
  - `/documents` (`documents/page.tsx`): Team document library with Public/Private/Hidden visibility management and status tracking.
  - `/requests` (`requests/page.tsx`): Owner Approvals Inbox (Permanent vs. 24h/7d expiring grants) and Sent Requests tracker backed by live SSE notifications.
  - `/login` & `/register`: JWT authentication pages.
- **Key UI Components (`apps/web/src/components/`):** `workspace-shell.tsx`, `chat-page-workspace.tsx`, `innovation-feed-panel.tsx`, `qa-workspace.tsx`, `upload-document-modal.tsx`, `mcp-connect-modal.tsx`, `appearance-modal.tsx` (`Soft Stone`, `Midnight Dark`, `Warm Paper` themes + `14px`/`16px`/`18px` font scaling), `select.tsx` (`SoftSelect`), `citation-drawer.tsx`, `markdown-answer.tsx`.

### 2.2 Core API & MCP Server (`services/api` — `teamvault-api`, FastAPI + Python 3.12)
- **REST & SSE Routers (`services/api/app/routers/`):**
  - `auth.py`: `/api/v1/auth/register`, `/login`, `/me` (bcrypt + HS256 JWT).
  - `teams.py`: Team creation, listing, and member role management synced to OpenFGA.
  - `documents.py`: Upload (`<= 50 MiB` to MinIO + atomic Postgres `documents` + `outbox_events`), listing (hiding non-discoverable private docs with `404`), status polling, and visibility updates.
  - `qa.py`: `POST /api/v1/qa/query` streaming SSE response (`status`, `token`, `citations`, `locked_documents`, `crag_meta`, `done`).
  - `access_requests.py`: Deduplicated request creation, inbox/sent views, Permanent or TTL-expiring approvals, and live Redis Pub/Sub notifications.
  - `notifications.py`: Real-time SSE stream (`/api/v1/notifications/stream`).
  - `feed.py`: Cross-team/team-only Innovation Feed posts, idempotent likes, threaded comments, and Outbox-backed `Copy-on-Adopt` cloning (`403` guard against private cross-team adoption).
  - `conversations.py`: User-isolated `/api/v1/conversations` CRUD + message history persistence.
  - `mcp.py` & `app/mcp_server.py`: Streamable HTTP MCP endpoint (`GET`/`POST`/`DELETE /mcp`, protocol `2025-03-26`) exposing 7 PEP-enforced tools (`teamvault_list_teams`, `teamvault_list_documents`, `teamvault_ask`, `teamvault_request_access`, `teamvault_list_access_requests`, `teamvault_list_feed`, `teamvault_adopt_feed_post`).
- **RAG & Scale Services (`services/api/app/services/` & `app/core/`):**
  - `pep.py`, `decomposer.py`, `embeddings.py`, `reranker.py`, `crag.py`, `synthesizer.py`, `qa_pipeline.py`.
  - `llm_provider.py`: LiteLLM routing supporting Groq (`groq/llama-3.3-70b-versatile` & `groq/llama-3.1-8b-instant`), OpenAI, Gemini, and Anthropic.
  - `scale_guards.py`: `PermissionAndQueryCache` (15s TTL Redis + in-memory cache with instant invalidation on approvals/visibility/team mutations) and `LLMConcurrencyLimiter` (`asyncio.Semaphore(64)` + circuit breaker).
  - `local_demo.py`: Self-contained in-memory demo runtime (`:8000`) with automatic background ingestion and seeded demo users (`alice@college.edu`, `bob@college.edu` / `password123`).

### 2.3 Async Ingestion Worker (`services/worker` — `teamvault-worker`) & Stdio MCP Bridge (`services/mcp`)
- `worker/outbox_relay.py` + `worker/tasks/ingest_document.py`: Relays PostgreSQL `outbox_events` (`processed_at IS NULL`) to Redis Streams (`teamvault:ingestion:stream`) with idempotency keys, exponential retry backoff, and Dead-Letter Queue (`teamvault:ingestion:dlq` after 3 failures).
- `worker/pipeline/`: `parser.py` (PyMuPDF/DOCX/Markdown page/heading extraction), `chunker.py` (contextual chunks), `embeddings.py` (dense + BM25 sparse), `graph_extractor.py` (Groq/LiteLLM + heuristic fallback to Neo4j `RELATES_TO` edges).
- `services/mcp/teamvault_mcp.py`: Zero-dependency Python `stdio` bridge for Claude Desktop, Cursor, and Windsurf.

### 2.4 Infrastructure, Containers & Database Schemas (`infra/`, `docker-compose.yml`)
- **15 Docker Compose Services:** `postgres` (PostgreSQL 16), `pgbouncer` (`transaction` pooling, 500 client -> 40 server connections), `redis` (Redis 7 AOF), `minio` + `minio-init`, `qdrant` (v1.12.5 dense + `bm25_sparse`), `neo4j` (5.26 Community + APOC), `openfga-migrate` + `openfga` (v1.8.4), `langfuse`, `infra-init`, `api` (4 Uvicorn workers), `worker`, `web`, and `nginx` (unbuffered SSE + `/mcp` reverse proxy).
- **SQL Migrations (`infra/postgres/migrations/`):**
  - `001_init.sql`: `users`, `teams`, `team_memberships`, `documents`, `access_requests`, `outbox_events`.
  - `002_innovation_feed.sql`: `feed_posts`, `feed_likes`, `feed_comments`, `feed_adoptions`.
  - `003_conversations_and_scale.sql`: `conversations`, `conversation_messages`, `idx_documents_team_ready`.

---

## 3. Current Production Architecture (200+ Concurrent Member Design)

```text
  [ Browser UI (/ /chat /documents /requests) ]   [ Claude / ChatGPT / Cursor ]
                       |                                        |
                       v                                        v (Streamable HTTP /mcp)
             +----------------------------------------------------------+
             |     Nginx Reverse Proxy (:80 / :8088, proxy_buffering off)|
             +----------------------------------------------------------+
                  |                                    |
                  v (UI Routes)                        v (/api/* & /mcp)
      +-----------------------+         +------------------------------------+
      | Next.js Web (:3000)   |         | FastAPI Gateway (4 Uvicorn Workers)|
      +-----------------------+         | - Redis Rate Limiter & Auth JWT    |
                                        | - PermissionAndQueryCache (15s)    |
                                        | - OpenFGA PEP (Before LLM)         |
                                        | - LLMConcurrencyLimiter (64)       |
                                        +------------------------------------+
                                          |        |         |           |
       +----------------------------------+        |         |           +--------------------+
       v                                           v         v                                v
+-------------+                             +----------+ +--------+                    +-----------+
| PgBouncer   |                             | Qdrant   | | Neo4j  |                    | Groq /    |
| (500 -> 40) |                             | Hybrid   | | Graph  |                    | LiteLLM   |
+-------------+                             +----------+ +--------+                    +-----------+
       |                                         ^            ^
       v                                         |            |
+--------------------+   Outbox Relay     +-----------------------------+
| PostgreSQL 16 +    | -----------------> | Redis Streams + DLQ Workers |
| MinIO + OpenFGA    |                    | PyMuPDF + Chunker + Graph   |
+--------------------+                    +-----------------------------+
```

### Key Architectural Guarantees
1. **Zero-Leakage Guarantee:** `PolicyEnforcementPoint` resolves `allowed_doc_ids` via OpenFGA (`ListObjects` + 15s Redis cache invalidated immediately on approvals/revocations/visibility changes). Both Qdrant `hybrid_search` and Neo4j `search_graph_facts` filter strictly by `doc_id IN allowed_doc_ids` *before* reranking, CRAG grading, or Groq LLM synthesis.
2. **Eventual Consistency Without Split-Brain:** File uploads write raw bytes to MinIO first, then commit `(documents, outbox_events)` in a single ACID PostgreSQL transaction. Workers retry up to 3 times before isolating poison-pill files to `teamvault:ingestion:dlq`.

---

## 4. Verification Status (As Observed Today)

- `python3 scripts/verify_infra.py`: **8 passed, 1 skipped, 0 failed** (`Docker & live services` skipped offline because `docker compose` plugin and `/var/run/docker.sock` are absent on this dev host).
- `services/api`: `ruff check app tests` (`All checks passed!`); `pytest -q services/api/tests` (**15 passed in 7.36s** — auth, teams, documents, Q&A PEP zero-leakage, SSE approvals, conversations CRUD, 200-user concurrency burst, Groq resolution, HTTP `/mcp` zero-leakage, and `stdio` MCP bridge).
- `services/worker`: `pytest -q services/worker/tests` (**5 passed in 2.97s** — ingestion idempotency, poison-pill DLQ, outbox relay recovery, PDF/DOCX/MD parsing).
- `tests/` (Phase 6 Security, Integration & RAGAS): **21 passed in 16.73s** (prompt injection defense, hidden doc 404 isolation, expiring TTL grants, outbox DLQ, offline RAGAS metrics).
- `apps/web`: `tsc --noEmit`, `npm run lint`, `node --test tests/sse-and-utils.test.mjs` (**3 passed**), and `npm run build` (**9/9 pages**).
- **Important Honesty Note:** Automated backend/Phase-6 tests currently verify business logic and security boundaries against in-memory protocol fakes (`FakePostgresStore`, `FakeOpenFGAStore`, `FakeQdrantStore`, `FakeNeo4jStore`) because Docker is not installed on this machine. Live testing against the real 15-container Docker Compose stack is the #1 Step P0 below.

---

## 5. Step-by-Step Next Steps to Production

### P0 — Critical Before Opening to Friends / Real Users
1. **Provision a Linux VPS & Install Docker:**
   - Recommended minimum: **4 vCPU, 8–16 GB RAM, 60 GB SSD** (Ubuntu 24.04) to host PostgreSQL, Qdrant, Neo4j, OpenFGA, MinIO, Redis, Langfuse, API, Worker, Web, and Nginx comfortably.
   - Install Docker Engine and the Docker Compose v2 plugin (`docker compose version`).
2. **Configure Production Secrets (`.env`):**
   - Copy `.env.example` to `.env`.
   - Generate a random 64-char `JWT_SECRET_KEY` (`openssl rand -hex 32`), rotate `POSTGRES_PASSWORD`, `MINIO_ROOT_PASSWORD`, `NEO4J_PASSWORD`, `LANGFUSE_NEXTAUTH_SECRET`, and `LANGFUSE_SALT`.
   - Set `GROQ_API_KEY` (required for live Llama 3.3 70B & Llama 3.1 8B), `NEXT_PUBLIC_API_URL=same-origin`, `FRONTEND_URL=https://your-domain.com`, and `CORS_ORIGINS=https://your-domain.com`.
3. **Boot the Full Docker Stack & Verify Real Stores:**
   - Run `docker compose up --build -d`.
   - Confirm `teamvault-infra-init` exits `0` (migrations `001`–`003`, Qdrant collection, Neo4j constraints, OpenFGA store/model created).
   - Run `python3 scripts/verify_infra.py --require-live` and run Phase 6 E2E against the live URL (`TEAMVAULT_API_URL=http://localhost:8000` / Playwright `test_teamvault_e2e.spec.ts`).
4. **Enable HTTPS / TLS Termination:**
   - Put Caddy, Certbot + Nginx, or Cloudflare SSL in front of port `8088` (`https://your-domain.com`). HTTPS is mandatory in browsers for **Voice Microphone** (`Web Speech API`), secure cookies/tokens, and reliable SSE streams.
5. **Set Up Automated Backups:**
   - Daily `pg_dump` backups for `teamvault` and `openfga` databases, MinIO bucket mirroring/versioning, Qdrant collection snapshots (`/collections/document_chunks/snapshots`), and off-host encrypted storage.

### P1 — Production Hardening (Weeks 1–2 Live)
6. **Enable Real Dense Embeddings:** Configure `OPENAI_API_KEY` (for `text-embedding-3-small` 1536-dim vectors) or deploy a local embedding microservice matching `QDRANT_DENSE_DIM=1536`, replacing the deterministic projection fallback with true semantic vectors.
7. **Email Verification, Password Reset & Team Invites:** Add transactional email (Resend / Postmark / AWS SES) so `/register` verifies ownership and team invites send clickable join links rather than requiring pre-registered accounts.
8. **Enable Live Langfuse + Alerting:** Log into Langfuse (`:3002`), generate `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY`, add them to `.env`, and add monitoring/alerts (Sentry for FastAPI/Next.js errors + Prometheus/Grafana or healthcheck webhook if `teamvault:ingestion:dlq` grows > 0).
9. **CI/CD Automation (GitHub Actions):** Automate `ruff`, `pytest`, `tsc`, `eslint`, Docker image builds, and migration checks on every pull request.
10. **Run Live RAGAS Benchmark:** Run `tests/ragas/eval_ragas.py --live` against real domain PDFs to tune `CRAG_PASS_THRESHOLD` and `DISCOVERY_SCORE_THRESHOLD`.

### P2 — Future Product Roadmap (V2+)
11. **SSO / Campus Login:** Google Workspace / Microsoft Entra ID / OIDC single sign-on via `openfga` group mapping.
12. **Slack / Discord / Microsoft Teams Bots:** Trigger `teamvault_ask` and one-click owner approval buttons right inside team chat channels.
13. **Document Versioning & Batch Folder Uploads:** Auto-diff updated syllabi/specs, re-index deltas, and support Google Drive / Notion sync connectors.
14. **Admin Compliance & Audit Export:** Exportable access-grant audit trail (who asked, who approved, when TTL expired) and per-team Groq token usage quotas.
