# TeamVault Launch Video Script & Production Bible (75 Seconds)

- **Format Deliverables:**
  - Landscape Master: `docs/marketing/team_rag_launch_1080p.mp4` (`1920x1080`, 60 fps, H.264 + AAC, 75.0s / 4500 frames)
  - Vertical Social Cut: `docs/marketing/team_rag_launch_vertical_9x16.mp4` (`1080x1920`, 60 fps, H.264 + AAC, 75.0s / 4500 frames)
  - Interactive Showcase Player: `docs/marketing/preview.html`
- **Visual Identity:** Apple Keynote / Linear kinetic typography layered over Soft-Glass Bento UI frames (`#0F1115` Obsidian, `#E85D3F` Coral Glow, `#B4B6B9` Soft Stone, `#EBE5D8` Warm Paper).
- **Audio Target:** 48 kHz stereo, `-14 LUFS` integrated loudness (`master_mix_75s.wav`).

---

## Verified Architecture & Product Facts (From `architecture_plan.tex` & Codebase)

- **Zero-Leakage Security Boundary:** OpenFGA (Zanzibar ReBAC) `ListObjects` + Python Policy Enforcement Point (PEP) runs deterministically *before* any chunk reaches the LLM. Private `discoverable=true` documents strip chunk text and scores at the PEP and return only `{doc_id, title, owner_name}` for a `Request Access` card.
- **Ingestion & Hybrid Retrieval:** MinIO (SHA-256) + PostgreSQL Transactional Outbox -> Redis Streams + Dead-Letter Queue (DLQ) -> Docling/PyMuPDF parser -> Contextual Chunking -> Qdrant Hybrid Search (Dense + Sparse BM25) + Neo4j GraphRAG (`doc_id` + `visibility` edge filtering) + `bge-reranker-v2-m3` Cross-Encoder + CRAG Grader (`CORRECT` / `AMBIGUOUS` / `INSUFFICIENT`).
- **Collaboration & Dedicated `/chat`:** Innovation Feed (`cross_team` / `team_only` with `403` private-doc guard, idempotent likes, threaded comments, 1-click Outbox-backed `Save to My Vector DB` Copy-on-Adopt) + ChatGPT-style `/chat` workspace (left Conversation History sidebar, Web Speech API Voice Mic, Stop/Edit/Regenerate/Copy, `CodeBlockCard` Copy code, live `Soft Stone` / `Midnight Dark` / `Warm Paper` themes, `14px`/`16px`/`18px` font scaling).
- **200+ Concurrent Scale & MCP:** PgBouncer transaction pooling (`500` client -> `40` DB connections), `AsyncConnectionPool(10..50)`, unbuffered Nginx SSE gateway (`uvicorn --workers 4`), Redis PEP Cache (`15s` TTL + instant invalidation, ~90% OpenFGA load reduction), Authorized Semantic Query Cache (`<20ms` repeat hits), `LLMConcurrencyLimiter` (`Semaphore(64)` + circuit breaker), Groq default LiteLLM routing (`groq/llama-3.3-70b-versatile` + `groq/llama-3.1-8b-instant`), and PEP-enforced `/mcp` Streamable HTTP (`2025-03-26`) + `services/mcp/teamvault_mcp.py` `stdio` bridge for Claude & OpenAI.

---

## Act-by-Act Script & Visual Sync

### Act I (0:00–0:15) — The Problem: *"Your Team's AI Has a Trust Problem"*
- **Mood & Audio:** Dark obsidian `#0F1115`, low-pass sub-bass pulse (108 BPM), red `#DC2626` security scanlines, rising tension sweep at 13.8s.
- **0:00–0:05 | Scene 1.1 — The Secret Leak**
  - *On-screen Title:* `Your Team's AI Has a Trust Problem` (`PROMPT INJECTION RISK`)
  - *Narration:* "Standard team chatbots force an ugly choice: lock everything in silos, or risk leaking private secrets to the wrong prompt."
  - *16:9 / 9:16 Visual:* 3D obsidian glass vault (`bg_act1_obsidian_fracture.png`) fractures under an injection prompt; a blurred secret (`DIST-2026-WAIVER`) flashes crimson before slamming shut.
- **0:05–0:10 | Scene 1.2 — The Silo Trap**
  - *On-screen Title:* `Siloed Docs. Fragile Prompts.` (`NO DETERMINISTIC BOUNDARY`)
  - *Narration:* "When you rely on LLM instructions to guard sensitive files, one clever query breaks the wall."
  - *16:9 / 9:16 Visual:* Drifting 3D bento cards show isolated PDF silos on one side and `POLICY BYPASSED` flashing on a naive prompt-guarded LLM card.
- **0:10–0:15 | Scene 1.3 — Deterministic Shift**
  - *On-screen Title:* `Enforce Access Before the LLM.` (`TEAMVAULT SECURITY BOUNDARY`)
  - *Narration:* "TeamVault enforces document permissions deterministically in code before a single token ever reaches the model."
  - *16:9 / 9:16 Visual:* A crisp Coral Glow (`#E85D3F`) barrier beam sweeps across the frame, wiping red noise into Soft Stone daylight right on the `15.0s` beat drop.

### Act II (0:15–0:32) — Zero-Leakage Architecture: *"Ask Freely. Share Safely."*
- **Mood & Audio:** Clean beat drop at `15.0s`, warm harmonic synth lift, crystalline approval chime at `27.2s`.
- **0:15–0:20 | Scene 2.1 — Granular Visibility & Transactional Outbox**
  - *On-screen Title:* `Ask Freely. Share Safely.` (`PUBLIC · PRIVATE · HIDDEN`)
  - *Narration:* "Upload files as Public, Private, or Hidden. A Transactional Outbox indexes every chunk across Qdrant Hybrid search, Neo4j GraphRAG, and OpenFGA."
  - *16:9 / 9:16 Visual:* Tilted Soft-Glass frame showcasing `ui_upload_visibility.png` with animated architecture badges (`Transactional Outbox`, `Qdrant Dense + BM25`, `Neo4j GraphRAG`, `OpenFGA ReBAC`).
- **0:20–0:26 | Scene 2.2 — Locked Request Access Card (Zero Leak)**
  - *On-screen Title:* `Zero-Leakage Discovery.` (`PEP BLOCKS LOCKED CHUNKS`)
  - *Narration:* "Ask a sensitive question: CRAG grades public context while the Policy Enforcement Point strips restricted text, surfacing only a safe Request Access card."
  - *16:9 / 9:16 Visual:* Live UI capture `ui_locked_request_card.png` showing `Prof. Rao Private Grading Rubric` with a Coral Glow callout: `0 Bytes Leaked — Title & Owner Only`.
- **0:26–0:32 | Scene 2.3 — Owner Approval & Instant Auto Re-Run**
  - *On-screen Title:* `One Approval. Instant Re-Run.` (`OPENFGA TUPLE -> LIVE REVEAL`)
  - *Narration:* "Once the owner approves—permanently or with an expiring grant—OpenFGA unlocks the tuple and automatically re-runs the query with full citations."
  - *16:9 / 9:16 Visual:* Spotlight cursor clicks `Approve` (`ui_approvals_inbox.png`), rippling into the unlocked cited answer (`ui_approved_rerun_answer.png`) with clickable `[1]` badges.

### Act III (0:32–0:48) — Cross-Team Innovation & Dedicated `/chat`: *"Stop Reinventing. Start Compounding."*
- **Mood & Audio:** Upbeat electronic arpeggio, tactile UI clicks, Voice Mic pop at `40.5s`, smooth theme-switch whooshes at `45.0s` and `46.5s`.
- **0:32–0:39 | Scene 3.1 — Innovation Feed & 1-Click Vector Adoption**
  - *On-screen Title:* `Stop Reinventing. Start Compounding.` (`INNOVATION FEED · 1-CLICK ADOPT`)
  - *Narration:* "Teams share breakthroughs on the Innovation Feed. Like, comment, and adopt another lab's benchmarks straight into your Vector DB in one click—isolated via Copy-on-Adopt."
  - *16:9 / 9:16 Visual:* `ui_dashboard_feed_stone.png` featuring `Hybrid CRAG Caching Benchmarks (920ms -> 185ms)`; cursor likes and clicks `Save to My Vector DB`.
- **0:39–0:44 | Scene 3.2 — Dedicated ChatGPT-Style `/chat`**
  - *On-screen Title:* `Dedicated /chat Workspace.` (`HISTORY · VOICE MIC · CODE COPY`)
  - *Narration:* "Switch to the full-screen /chat workspace with persistent history, Voice Mic dictation, Edit and Regenerate, and one-click code copy."
  - *16:9 / 9:16 Visual:* `ui_chat_streaming_stone.png` highlighting left Conversation History sidebar, Voice Mic waveform pulse, citations, and `Copy code`.
- **0:44–0:48 | Scene 3.3 — Live Theme Switching**
  - *On-screen Title:* `Three Themes. Your Focus.` (`SOFT STONE · MIDNIGHT DARK · WARM PAPER`)
  - *Narration:* "Shift effortlessly between Soft Stone, Midnight Dark, and Warm Paper with custom SoftSelect controls."
  - *16:9 / 9:16 Visual:* Diagonal wipe cycling `ui_appearance_modal.png`, `ui_chat_paper.png`, and `ui_dashboard_feed_midnight.png`.

### Act IV (0:48–1:03) — Built for Scale & Every AI Client: *"200+ Members. Groq Speed. Your Favorite Chatbot."*
- **Mood & Audio:** High-precision rhythmic pulse, telemetry ticks, MCP connect chime at `58.8s`.
- **0:48–0:55 | Scene 4.1 — 200+ Concurrent Member Architecture**
  - *On-screen Title:* `200+ Members. Groq Speed.` (`PGBOUNCER · REDIS · NGINX SSE · GROQ 70B`)
  - *Narration:* "Built for 200+ concurrent members with PgBouncer pooling, Redis permission caching, unbuffered Nginx SSE, and Groq Llama 3.3 70B inference."
  - *16:9 / 9:16 Visual:* Midnight Dark Soft-Glass telemetry cards over `bg_act2_vault_graph.png` animating `200+ Concurrent Users`, `500 -> 40 PgBouncer Pool`, `<20ms Semantic Cache`, and `Groq Llama 3.3 70B`.
- **0:55–1:03 | Scene 4.2 — Connect MCP (Claude & OpenAI)**
  - *On-screen Title:* `Your Favorite Chatbot. Zero Leakage.` (`CONNECT MCP · CLAUDE & OPENAI`)
  - *Narration:* "Click Connect MCP to plug TeamVault straight into Claude Desktop via stdio or OpenAI and Claude Web over Streamable HTTP—with the exact same zero-leakage guarantees."
  - *16:9 / 9:16 Visual:* Dual 3D bento frames showing `ui_mcp_remote.png` (Remote `/mcp` + OpenAI Responses API snippet) flipping cleanly to `ui_mcp_stdio.png` (`claude_desktop_config.json`).

### Act V (1:03–1:15) — Hero Finale & CTA: *"TeamVault — Collaborate Without Compromise."*
- **Mood & Audio:** Harmonic peak at `63.0s`, triumphant chord resolve at `69.5s`, clean fade at `74.5–75.0s`.
- **1:03–1:09 | Scene 5.1 — Soft-Glass Bento Mosaic**
  - *On-screen Title:* `Permission-Aware CRAG + GraphRAG` (`DOCKER COMPOSE TURNKEY STACK`)
  - *Narration:* "One Docker Compose stack. Hybrid Qdrant and Neo4j retrieval, OpenFGA security, Innovation Feed, and MCP."
  - *16:9 / 9:16 Visual:* 3D pull-back mosaic of all 5 hero UI cards floating over `bg_act5_finale_bento.png` with Coral Glow metric pills.
- **1:09–1:15 | Scene 5.2 — Hero Brand Lockup**
  - *On-screen Title:* `TeamVault` / `Collaborate Without Compromise.`
  - *Narration:* "TeamVault. Collaborate without compromise."
  - *16:9 / 9:16 Visual:* Centered obsidian & Coral Glow mark, bold lockup, and bottom stack pill bar (`OpenFGA · Qdrant · Neo4j · Groq · /mcp`), holding cleanly to `75.0s`.
