# TeamVault API Service (`services/api`)

FastAPI gateway acting as the deterministic **Policy Enforcement Point (PEP)**, authentication service, Transactional Outbox upload entrypoint, CRAG + GraphRAG query engine, and SSE notification/stream hub.

## Package Layout
```text
services/api/
├── app/
│   ├── core/
│   │   └── config.py      # Environment settings via Pydantic v2
│   └── main.py            # FastAPI entrypoint & /health probe
├── tests/
└── pyproject.toml
```

## Contract
Implement all endpoints and SSE events defined in `../../contracts/openapi_contract.yaml` and `../../contracts/api_contract.md`.

## Local Run
```bash
cd services/api
uv sync --extra dev
uv run uvicorn app.main:app --reload --port 8000
```
