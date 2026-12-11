# TeamVault MCP Server (Claude, ChatGPT / OpenAI, Cursor)

Connect any external MCP-compatible AI assistant to your TeamVault workspace while preserving **100% OpenFGA zero-leakage document permissions**.

## Available Tools
- `teamvault_list_teams` — List teams the authenticated user belongs to.
- `teamvault_list_documents` — List accessible documents and discoverable locked metadata.
- `teamvault_ask` — Full CRAG + Hybrid Qdrant + GraphRAG + Groq Q&A with `[1]` citations and metadata-only `locked_documents`.
- `teamvault_request_access` — Request read access to a locked private document from its owner.
- `teamvault_list_access_requests` — Check outgoing or incoming owner approval requests.
- `teamvault_list_feed` / `teamvault_adopt_feed_post` — Browse the Innovation Feed and adopt papers into your team's Vector DB.

---

## Option 1: Remote Streamable HTTP (ChatGPT / OpenAI / Claude Connectors)
Point your client to:
- **Server URL:** `https://<your-domain-or-gateway>/mcp` (or `http://localhost:8088/mcp` / `http://localhost:8000/mcp` locally)
- **Header:** `Authorization: Bearer <YOUR_TEAMVAULT_JWT>`

Copy your token & config directly from the **Connect MCP** button inside TeamVault's `/chat` page.

### OpenAI Responses API Example
```python
from openai import OpenAI

client = OpenAI()
resp = client.responses.create(
    model="gpt-4.1",
    tools=[{
        "type": "mcp",
        "server_label": "teamvault",
        "server_url": "https://<your-domain>/mcp",
        "headers": {"Authorization": "Bearer <YOUR_TEAMVAULT_JWT>"},
        "require_approval": "never",
    }],
    input="Search our CS-301 team docs and explain the grading breakdown.",
)
print(resp.output_text)
```

---

## Option 2: Claude Desktop / Cursor (`stdio` Bridge)
Add this block to your `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "teamvault": {
      "command": "python3",
      "args": ["/path/to/team-Rag/services/mcp/teamvault_mcp.py"],
      "env": {
        "TEAMVAULT_API_URL": "http://localhost:8000",
        "TEAMVAULT_EMAIL": "alice@college.edu",
        "TEAMVAULT_PASSWORD": "password123"
      }
    }
  }
}
```
You can also set `"TEAMVAULT_TOKEN": "<jwt>"` instead of email/password.
