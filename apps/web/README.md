# TeamVault Web Frontend (`apps/web`)

Next.js (App Router) + TypeScript + Tailwind CSS + shadcn/ui collaborative UI for the TeamVault platform.

## Responsibilities (`frontend-ui` worker)
- **Authentication & Team Switcher:** Register, login, JWT session handling, and team creation/membership management.
- **Document Upload & Visibility Controls:** Upload PDF/DOCX/Markdown with `public` vs `private` visibility and `discoverable` toggle, plus live indexing status tracking.
- **Q&A Chat with SSE Streaming:** Stream `status`, `token`, `citations`, `locked_documents`, `crag_meta`, and `done` events from `POST /api/v1/qa/query`.
- **Permission Request & Owner Approvals Inbox:** Render *Request Access* cards for locked discoverable documents, receive real-time notifications via `GET /api/v1/notifications/stream`, and auto re-run blocked queries upon owner approval.

## API Contract
All request/response payloads and SSE event schemas are defined in:
- `../../contracts/openapi_contract.yaml`
- `../../contracts/api_contract.md`

## Local Development
```bash
cp ../../.env.example .env.local
npm install
npm run dev
```
The UI runs on `http://localhost:3000` and talks to FastAPI on `http://localhost:8000` (configurable via `NEXT_PUBLIC_API_URL`).
