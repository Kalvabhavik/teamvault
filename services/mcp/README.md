# Team-RAG MCP Server (Claude, ChatGPT / OpenAI, Cursor)

Connect any external MCP-compatible AI assistant to your Team-RAG workspace while preserving **100% OpenFGA zero-leakage document permissions**.

## Available Tools
- `teamrag_list_teams` — List teams the authenticated user belongs to.
- `teamrag_list_documents` — List accessible documents and discoverable locked metadata.
- `teamrag_ask` — Full CRAG + Hybrid Qdrant + GraphRAG + Groq Q&A with `[1]` citations and metadata-only `locked_documents`.
- `teamrag_request_access` — Request read access to a locked private document from its owner.
- `teamrag_list_access_requests` — Check outgoing or incoming owner approval requests.
- `teamrag_list_feed` / `teamrag_adopt_feed_post` — Browse the Innovation Feed and adopt papers into your team's Vector DB.

---

## Option 1: Remote Streamable HTTP (ChatGPT / OpenAI / Claude Connectors)
Point your client to:
- **Server URL:** `https://<your-domain-or-gateway>/mcp` (or `http://localhost:8088/mcp` / `http://localhost:8000/mcp` locally)
- **Header:** `Authorization: Bearer <YOUR_TEAMRAG_JWT>`

Copy your token & config directly from the **Connect MCP** button inside Team-RAG's `/chat` page.

### OpenAI Responses API Example
```python
from openai import OpenAI

client = OpenAI()
resp = client.responses.create(
    model="gpt-4.1",
    tools=[{
        "type": "mcp",
        "server_label": "team_rag",
        "server_url": "https://<your-domain>/mcp",
        "headers": {"Authorization": "Bearer <YOUR_TEAMRAG_JWT>"},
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
    "team-rag": {
      "command": "python3",
      "args": ["/path/to/team-Rag/services/mcp/teamrag_mcp.py"],
      "env": {
        "TEAMRAG_API_URL": "http://localhost:8000",
        "TEAMRAG_EMAIL": "alice@college.edu",
        "TEAMRAG_PASSWORD": "password123"
      }
    }
  }
}
```
You can also set `"TEAMRAG_TOKEN": "<jwt>"` instead of email/password.
