# TeamVault Phase 6 Verification & Evaluation Suite

This directory contains the comprehensive security, integration, resilience, RAGAS evaluation, and end-to-end Playwright verification suite for **TeamVault**.

## Structure

- `security/test_zero_leakage.py` — Zero-leakage PEP enforcement tests (private chunk exclusion from LLM prompts, adversarial prompt-injection resistance, `discoverable=false` 404 existence-hiding, Neo4j GraphRAG edge filtering, cross-team isolation, SHA-256 dedup privacy).
- `integration/test_approval_flow.py` — Full upload -> Q&A locked card -> deduplicated access request -> owner approve (permanent & TTL) -> automatic access -> fail-closed expiration/revocation/denial & visibility toggle tests.
- `integration/test_outbox_dlq.py` — Transactional Outbox atomicity, relay resilience, idempotent worker retries, and Dead-Letter Queue (DLQ) poison-pill isolation tests.
- `ragas/golden_dataset.json` — Curated golden evaluation dataset covering `CORRECT`, `AMBIGUOUS`, `INSUFFICIENT`, GraphRAG multi-hop, and locked-private zero-leakage cases.
- `ragas/eval_ragas.py` & `ragas/test_eval_ragas.py` — RAGAS evaluation harness supporting both deterministic offline scoring and live LiteLLM/RAGAS mode.
- `e2e/test_teamvault_e2e.spec.ts` & `e2e/playwright.config.ts` — Full browser Playwright E2E spec covering upload visibility controls, streaming Q&A citations, locked request card, owner approval inbox, and live SSE auto re-run.

## Running

```bash
# Offline RAGAS evaluation (works standalone with Python 3.12+)
python3 tests/ragas/eval_ragas.py --mode offline

# Security & integration tests (using services/api venv once backend-rag lands)
services/api/.venv/bin/pytest tests/ -v

# Live stack E2E Playwright (with API + Worker + Web running)
npx playwright test --config=tests/e2e/playwright.config.ts
```
