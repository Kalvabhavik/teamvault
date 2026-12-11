<div align="center">

# TeamVault

**Zero-Leakage Collaborative RAG Platform with OpenFGA Permissions, Hybrid + GraphRAG Retrieval, Innovation Feed, Voice `/chat`, Groq Speed & Native MCP**

[![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![Next.js 15](https://img.shields.io/badge/Next.js-15_App_Router-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-Async_SSE-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![OpenFGA](https://img.shields.io/badge/AuthZ-OpenFGA_Zanzibar_ReBAC-10B981)](https://openfga.dev/)
[![Qdrant](https://img.shields.io/badge/Vector_DB-Qdrant_Hybrid-DC244C)](https://qdrant.tech/)
[![Neo4j](https://img.shields.io/badge/GraphRAG-Neo4j_5.26-008CC1?logo=neo4j&logoColor=white)](https://neo4j.com/)
[![Groq](https://img.shields.io/badge/LLM-Groq_Llama_3.3_70B-F55036)](https://groq.com/)
[![MCP](https://img.shields.io/badge/MCP-Streamable_HTTP_%26_stdio-E85D3F)](https://modelcontextprotocol.io/)
[![Docker Compose](https://img.shields.io/badge/Docker_Compose-15_Services-2496ED?logo=docker&logoColor=white)](docker-compose.yml)

[Watch 60s Launch Video (1080p)](docs/marketing/team_rag_launch_1080p.mp4) · [Interactive Chapter Player](docs/marketing/preview.html) · [Architecture Plan](architecture_plan.tex) · [Final Report & Roadmap](docs/TEAMVAULT_FINAL_REPORT_AND_ROADMAP.md) · [Swarm Engineering Logbook](docs/swarm_logs/master_logbook.tex)

</div>

---

## Executive Summary & Problem Statement

Colleges, research labs, and engineering organizations hit a broken tradeoff when building shared AI knowledge bases:

1. **The Silo Trap:** Teams keep notes, benchmark reports, grading rubrics, and design specifications scattered across Drive folders, Slack/Discord channels, and personal laptops. Teams repeatedly re-solve problems another lab has already documented.
2. **The AI Leakage Vulnerability:** Conventional RAG assistants dump every team file into one vector index and rely on fragile prompt rules (*"do not reveal confidential content"*). One indirect question or prompt-injection attack leaks restricted data straight through the LLM.

**TeamVault** eliminates both failure modes architecturally:
- **Deterministic Pre-Retrieval Authorization (`OpenFGA + PEP`):** Every document is uploaded as `public`, `private (discoverable)`, or `private (hidden)`. Relationship-based access control (Zanzibar ReBAC via OpenFGA) runs **in application code before vector search, graph traversal, reranking, or LLM synthesis**. Unauthorized chunk text never enters a prompt buffer or network response.
- **Discovery Without Data Exposure (`Ask -> Request Access -> Approve -> Auto Re-Run`):** When a teammate asks a question touching a discoverable private document, TeamVault streams grounded public citations immediately and emits a separate metadata-only **Request Access** card (`doc_id`, `title`, `owner_name`). Once the owner clicks **Approve** (permanently or with an expiring `24h` / `7d` TTL grant), live SSE notifications trigger an automatic re-run that reveals the cited answer.
- **Cross-Team Innovation Feed (`Copy-on-Adopt`):** Teams publish shared breakthroughs to an organization feed with likes, threaded comments, and 1-click **Save to Vector DB**, safely cloning public content into the adopter's isolated workspace index without leaking private dependencies.
- **Dedicated ChatGPT-Style `/chat` + Native MCP Bridge:** Members collaborate inside a full-screen multi-conversation AI workspace (Voice Microphone input, Stop/Edit/Regenerate, code-block copy, `[1]` Citation Drawer, and live `Soft Stone` / `Midnight Dark` / `Warm Paper` themes) **or** connect **Claude Desktop, ChatGPT / OpenAI, and Cursor** directly through TeamVault's PEP-enforced Model Context Protocol (`/mcp` HTTP & `stdio` bridge).

---

## Product Visual Tour

| Team Dashboard & Innovation Feed | Zero-Leakage Request Access -> Approved Re-Run |
| :---: | :---: |
| ![Innovation Feed & Team Telemetry](docs/marketing/assets/ui_dashboard_feed_stone.png) | ![Approved Instant Re-Run Citation](docs/marketing/assets/ui_approved_rerun_answer.png) |
| **Dedicated `/chat` Workspace (Warm Paper Theme)** | **Connect MCP Server (`stdio` & Remote HTTP)** |
| ![Dedicated /chat Workspace](docs/marketing/assets/ui_chat_paper.png) | ![Connect MCP Modal](docs/marketing/assets/ui_mcp_stdio.png) |

---

## System Architecture

```text
  [ Browser UI: /, /chat, /documents, /requests ]       [ Claude Desktop / ChatGPT / Cursor ]
                        |                                                 |
                        v (HTTP / SSE)                                    v (JSON-RPC 2.0 /mcp)
           +-------------------------------------------------------------------+
           |   Nginx Reverse Proxy (:8088, proxy_buffering off, SSE/MCP)       |
           +-------------------------------------------------------------------+
                 |                                               |
                 v (UI Routes)                                   v (/api/* & /mcp)
   +---------------------------+                 +-----------------------------------------+
   | Next.js 15 Frontend       |                 | FastAPI Gateway (4 Uvicorn Workers)       |
   | (:3000 Soft-Glass Bento)  |                 | - Redis Sliding-Window Rate Limiter     |
   +---------------------------+                 | - HS256 JWT Auth + Conversation History   |
                                                 | - PermissionAndQueryCache (15s TTL)       |
                                                 | - OpenFGA PEP Filter (Pre-Retrieval)      |
                                                 | - LLMConcurrencyLimiter (Semaphore(64))   |
                                                 +-----------------------------------------+
                                                   |          |           |            |
        +------------------------------------------+          |           |            +----------------------+
        v                                                     v           v                                   v
  +--------------+                                     +------------+ +---------+                      +-------------+
  | PgBouncer    |                                     | Qdrant     | | Neo4j   |                      | Groq /      |
  | (500 -> 40)  |                                     | Dense+BM25 | | Graph   |                      | LiteLLM     |
  +--------------+                                     +------------+ +---------+                      +-------------+
        |                                                     ^            ^
        v                                                     |            |
  +--------------------------+   Outbox Relay       +---------------------------------+
  | PostgreSQL 16 +          | -------------------> | Redis Streams + Consumer Pool   |
  | MinIO S3 + OpenFGA Store |   (ACID Outbox)      | PyMuPDF + Chunker + Graph + DLQ |
  +--------------------------+                      +---------------------------------+
```

### Core Architectural & Distributed Systems Patterns

| Domain | Pattern & Modules | Why It Matters |
| :--- | :--- | :--- |
| **Access Control (ReBAC)** | **OpenFGA 1.8.4 + Code-Level PEP**<br>`services/api/app/services/pep.py`<br>`infra/openfga/model.fga` | Computes `allowed_doc_ids` (`team#member`, `public` relation, direct `owner`, or condition-bound `approved_viewer` TTL grant) and injects `doc_id IN allowed_doc_ids` into both Qdrant and Neo4j queries before any text touches the LLM. |
| **Eventual Consistency** | **Transactional Outbox + Redis Streams + DLQ**<br>`services/worker/worker/outbox_relay.py`<br>`services/worker/worker/tasks/ingest_document.py` | Uploading writes file bytes to MinIO, then commits `(documents, outbox_events)` in one atomic PostgreSQL transaction. The relay pushes events to `teamvault:ingestion:stream`; workers guarantee idempotent upserts, exponential retry backoff, and Dead-Letter Queue (`teamvault:ingestion:dlq`) isolation after 3 failures. |
| **Retrieval Pipeline (RAG)** | **Hybrid Search + Cross-Encoder + CRAG + GraphRAG**<br>`decomposer.py`, `embeddings.py`, `reranker.py`, `crag.py`, `synthesizer.py`, `qa_pipeline.py` | Decomposes multi-part prompts, fuses Qdrant dense + `bm25_sparse` vectors via Reciprocal Rank Fusion (RRF), queries Neo4j permission-tagged `RELATES_TO` facts, reranks candidates, runs Corrective RAG (`CORRECT` / `AMBIGUOUS` / `INCORRECT`) grading, and streams inline `[1]` cited markdown. |
| **200+ User Concurrency** | **Connection Pooling + PEP Cache + Backpressure**<br>`services/api/app/core/scale_guards.py`<br>`infra/postgres/migrations/003_conversations_and_scale.sql` | PgBouncer (`transaction` pool: `500` client -> `40` server connections), 15s `PermissionAndQueryCache` (instantly invalidated on approvals, team joins, or visibility flips), `LLMConcurrencyLimiter` (`asyncio.Semaphore(64)` + circuit breaker), and unbuffered Nginx SSE. |
| **LLM Routing** | **Groq Default via LiteLLM + OTel Tracing**<br>`services/api/app/core/llm_provider.py` | Routes chat synthesis to `groq/llama-3.3-70b-versatile` and fast routing/CRAG tasks to `groq/llama-3.1-8b-instant` with OpenAI, Gemini, and Anthropic fallbacks plus Langfuse/OpenTelemetry tracing. |
| **External Agent Interop** | **Streamable HTTP `/mcp` & Zero-Dep `stdio` Bridge**<br>`services/api/app/mcp_server.py`<br>`services/mcp/teamvault_mcp.py` | Implements MCP protocol `2025-03-26` exposing 7 PEP-enforced tools (`teamvault_list_teams`, `teamvault_list_documents`, `teamvault_ask`, `teamvault_request_access`, `teamvault_list_access_requests`, `teamvault_list_feed`, `teamvault_adopt_feed_post`) using user Bearer JWTs. |

---

## Container Stack & Database Schemas

### 15 Docker Compose Services (`docker-compose.yml`)

| Service | Image / Runtime | Exposed Port(s) | Responsibility |
| :--- | :--- | :--- | :--- |
| `nginx` | `nginx:1.27-alpine` | `8088` (`GATEWAY_PORT`) | Single-origin reverse proxy (UI + unbuffered `/api` SSE + `/mcp`) |
| `web` | `apps/web` (Next.js 15) | `3000` (`WEB_PORT`) | React 19 / TypeScript UI (`/` Feed, `/chat`, `/documents`, `/requests`, `/login`, `/register`) |
| `api` | `services/api` (4 Uvicorn workers) | `8000` (`API_PORT`) | Core REST API, SSE Q&A & notification streams, PEP, MCP server |
| `worker` | `services/worker` (Python 3.12) | Internal | Outbox relay -> Redis Streams ingestion, PDF/DOCX/MD chunking, Qdrant & Neo4j indexing |
| `pgbouncer` | `edoburu/pgbouncer:v1.23.1-p3` | Internal (`6432`) | Transaction connection pooling for 200+ concurrent members |
| `postgres` | `postgres:16-alpine` | `5432` | ACID source of truth (`teamvault`, `openfga`, `langfuse` DBs) |
| `redis` | `redis:7-alpine` (AOF) | `6379` | Streams queue, DLQ, sliding-window rate limits, PEP cache, notification Pub/Sub |
| `minio` / `minio-init` | `minio/minio` | `9000`, `9001` | S3-compatible object storage for raw uploaded documents (`teamvault-docs` bucket) |
| `qdrant` | `qdrant/qdrant:v1.12.5` | `6333`, `6334` | Hybrid collection (`document_chunks`: 1536-dim dense + `bm25_sparse`) |
| `neo4j` | `neo4j:5.26-community` (+APOC) | `7474`, `7687` | Knowledge graph entities & `RELATES_TO` relationships tagged per `doc_id` |
| `openfga` / `openfga-migrate` | `openfga/openfga:v1.8.4` | `8080`, `8081`, `3001` | Zanzibar ReBAC authorization engine enforcing TTL conditions |
| `langfuse` | `langfuse/langfuse:2` | `3002` | OpenTelemetry trace and LLM latency/cost observability UI |
| `infra-init` | Python 3.12 bootstrapper | One-shot (`exit 0`) | Applies SQL migrations `001`–`003`, initializes Qdrant, Neo4j constraints, and OpenFGA model |

### PostgreSQL Migrations (`infra/postgres/migrations/`)

- `001_init.sql`: `users`, `teams`, `team_memberships`, `documents`, `access_requests`, `outbox_events` (atomic trigger-protected queue).
- `002_innovation_feed.sql`: `feed_posts`, `feed_likes`, `feed_comments`, `feed_adoptions` (cross-team Copy-on-Adopt audit).
- `003_conversations_and_scale.sql`: `conversations`, `conversation_messages`, `idx_documents_team_ready`.

---

## Quick Start

### Option A — Full Production-Style Docker Compose Stack

**Prerequisites:** Docker Engine (`24+`), Docker Compose v2 (`docker compose version`), and at least `8–16 GB RAM` (`4 vCPU` recommended).

```bash
git clone https://github.com/Kalvabhavik/teamvault.git
cd teamvault

# 1. Create environment config
cp .env.example .env

# 2. Recommended: add your Groq API key and rotate dev secrets in .env
#    GROQ_API_KEY=gsk_...
#    JWT_SECRET_KEY=$(openssl rand -hex 32)

# 3. Build and start all 15 services
docker compose up --build -d

# 4. Watch infra-init complete and verify live health
docker compose logs -f infra-init
python3 scripts/verify_infra.py --require-live
```

Once healthy:
- **Unified Gateway (Recommended):** `http://localhost:8088` (serves Next.js UI, `/api/*`, and `/mcp`)
- **Direct Next.js UI / FastAPI / Langfuse / MinIO:** `:3000`, `:8000`, `:3002`, `:9001`

---

### Option B — Fast Zero-Docker Local Demo Runtime

To explore the full UI, Innovation Feed, `/chat`, approvals workflow, and MCP server on a machine **without Docker**:

```bash
# Terminal 1 — Start self-contained FastAPI demo backend (:8000)
cd services/api
uvicorn app.local_demo:app --host 127.0.0.1 --port 8000

# Terminal 2 — Start Next.js frontend (:3000)
cd apps/web
npm install
npm run dev
```

Open `http://localhost:3000` and log in with either pre-seeded demo account:
- **Owner / Instructor:** `alice@college.edu` / `password123` (owns *CS-301 Private Grading Rubric*)
- **Teammate / Student:** `bob@college.edu` / `password123` (triggers *Request Access* -> *Approve* -> *Auto Re-Run*)

---

## Connecting Claude Desktop, Cursor & ChatGPT via MCP

Open **Connect MCP** in the left navigation bar to copy a personalized Bearer JWT, or configure [services/mcp/teamvault_mcp.py](services/mcp/teamvault_mcp.py) (`Python 3.10+` stdlib only, zero external packages):

### Claude Desktop / Cursor (`stdio` transport)

```json
{
  "mcpServers": {
    "teamvault": {
      "command": "python3",
      "args": ["/absolute/path/to/teamvault/services/mcp/teamvault_mcp.py"],
      "env": {
        "TEAMVAULT_API_URL": "http://localhost:8088",
        "TEAMVAULT_TOKEN": "<your-jwt-token>"
      }
    }
  }
}
```

### Remote Streamable HTTP (`/mcp` for ChatGPT Connectors / Claude Web)
- **Endpoint:** `https://your-domain.com/mcp` (`http://localhost:8088/mcp` locally)
- **Protocol Header:** `MCP-Protocol-Version: 2025-03-26` + `Authorization: Bearer <your-jwt-token>`
- Every MCP call runs under the authenticated user's OpenFGA permissions — locked private files return metadata-only prompts until approved.

---

## Repository Structure

```text
teamvault/
├── apps/
│   ├── web/                     # Next.js 15 App Router frontend (Soft Stone, Midnight, Warm Paper)
│   └── marketing-video/         # Programmatic 60fps Chromium CDP + FFmpeg video renderer
├── contracts/
│   └── openapi.json             # API schema contracts between backend and frontend
├── docs/
│   ├── TEAMVAULT_FINAL_REPORT_AND_ROADMAP.md
│   ├── teamvault_final_report.tex
│   ├── marketing/               # 60s 1080p & 9:16 MP4 cuts, preview.html, storyboard, captions.srt
│   └── swarm_logs/              # Chronological beginner-friendly LaTeX build logbook (entries 00-24)
├── infra/
│   ├── nginx/nginx.conf         # Unbuffered SSE + /mcp reverse proxy configuration
│   ├── openfga/                 # model.fga schema + bootstrap script
│   ├── postgres/                # SQL migrations (001_init, 002_innovation_feed, 003_conversations_and_scale)
│   ├── neo4j/ & qdrant/         # Graph constraints & hybrid vector collection setup
│   └── init_all.py              # Container bootstrapper for fresh deployments
├── scripts/
│   ├── bootstrap_env.py
│   └── verify_infra.py          # Manifest, SQL, FGA, Cypher, syntax, and live stack verifier
├── services/
│   ├── api/                     # FastAPI gateway, PEP, RAG pipeline, Scale guards, HTTP /mcp, local_demo
│   ├── worker/                  # Outbox relay, Redis Streams consumer, parser/chunker/graph extractor
│   └── mcp/teamvault_mcp.py     # Zero-dependency stdlib stdio MCP bridge
├── tests/                       # Phase 6 security, zero-leakage, prompt injection, TTL, DLQ & RAGAS suite
├── docker-compose.yml
└── .env.example
```

---

## Verification Status (Verified & Observed)

| Suite | Command Run | Observed Result | Scope Note |
| :--- | :--- | :--- | :--- |
| **Infra & Manifests** | `python3 scripts/verify_infra.py` | **8 passed, 1 skipped, 0 failed** | Validates `docker-compose.yml`, SQL `001`–`003`, `model.fga`, Cypher constraints, `80` Python AST compiles; live Docker check skipped when Docker daemon is absent on host |
| **API Lint & Tests** | `ruff check` + `pytest -q services/api/tests` | **All lint clean; 15 passed (`7.36s`)** | Auth, teams, doc visibility, Q&A PEP isolation, SSE approvals, conversations CRUD, 200-user burst concurrency, Groq config, HTTP + stdio MCP |
| **Worker Pipeline** | `pytest -q services/worker/tests` | **5 passed (`2.97s`)** | Ingestion idempotency, 3-retry poison-pill DLQ, outbox relay recovery, PDF/DOCX/MD parsing |
| **Phase 6 Security & RAGAS** | `pytest -q tests` | **21 passed (`16.73s`)** | Prompt injection leakage resistance, hidden doc `404` masking, expiring TTL grants, DLQ, offline RAGAS metrics |
| **Frontend Build & Checks** | `tsc --noEmit`, `npm run lint`, `node --test`, `npm run build` | **0 TS/ESLint errors; 3/3 unit tests; 9/9 Next.js pages built** | Verified production bundle across all App Router pages |

> **Honesty & Live Environment Note:** Backend, worker, and Phase-6 tests above verify security boundaries and pipeline contracts against deterministic in-memory protocol stores (`FakePostgresStore`, `FakeOpenFGAStore`, `FakeQdrantStore`, `FakeNeo4jStore`) because Docker Engine was not installed on the build host. Running end-to-end checks against the live 15-container Docker Compose stack is Step 1 of the P0 Production Checklist below.

---

## Production Readiness Roadmap

Full operational details are documented in [docs/TEAMVAULT_FINAL_REPORT_AND_ROADMAP.md](docs/TEAMVAULT_FINAL_REPORT_AND_ROADMAP.md) and [docs/teamvault_final_report.tex](docs/teamvault_final_report.tex).

- **P0 — Before Opening to Real Users**
  1. Provision a Linux VPS (`>= 4 vCPU`, `8–16 GB RAM`, `60 GB SSD`) with Docker Engine + Compose v2.
  2. Create `.env`, rotate all dev secrets (`JWT_SECRET_KEY`, Postgres/MinIO/Neo4j/Langfuse credentials), configure `GROQ_API_KEY`, `FRONTEND_URL`, and `CORS_ORIGINS`.
  3. Boot `docker compose up --build -d`, confirm `teamvault-infra-init` exits `0`, and run `python3 scripts/verify_infra.py --require-live` plus Playwright E2E against live containers.
  4. Place **Caddy, Certbot + Nginx, or Cloudflare TLS** in front of port `8088` (`https://`) — HTTPS is mandatory in browsers for **Voice Microphone** (`Web Speech API`), SSE streams, and JWT security.
  5. Schedule encrypted daily backups for `teamvault` + `openfga` PostgreSQL databases, Qdrant snapshots, Neo4j dumps, and MinIO objects.
- **P1 — Short-Term Hardening:** Enable true semantic vectors (`OPENAI_API_KEY` or internal `1536`-dim embedding service), transactional email verification/invites, Langfuse keys + Sentry + DLQ alerts, GitHub Actions CI, and live `tests/ragas/eval_ragas.py --live` threshold tuning.
- **P2 — V2 Expansion:** Campus/Enterprise SSO (Google/Microsoft/OIDC -> OpenFGA group mapping), Slack/Discord/Teams approval bots, document version diffs with Drive/Notion connectors, and compliance audit exports.

---

## Engineering Logbook

Every milestone of TeamVault (infrastructure, PEP, worker pipeline, Soft-Glass Bento redesign, Innovation Feed, `/chat` scaling, Groq + MCP integration, video pipeline, and A/V sync) is documented step-by-step in beginner-friendly LaTeX under [docs/swarm_logs/master_logbook.tex](docs/swarm_logs/master_logbook.tex).
