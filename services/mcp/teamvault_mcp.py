#!/usr/bin/env python3
"""Standalone stdio MCP (Model Context Protocol) bridge for TeamVault.

Zero third-party dependencies (Python 3.10+ stdlib only). Connects Claude Desktop,
Cursor, Windsurf, or local agents to a TeamVault backend over JSON-RPC 2.0 stdio
while enforcing full OpenFGA user permissions via the remote `/mcp` endpoint.

Environment variables:
  TEAMVAULT_API_URL   Base URL of TeamVault API or Nginx gateway (default: http://localhost:8000)
  TEAMVAULT_TOKEN     Bearer JWT token (optional if TEAMVAULT_EMAIL + TEAMVAULT_PASSWORD are set)
  TEAMVAULT_EMAIL     Account email used for automatic login when TEAMVAULT_TOKEN is absent
  TEAMVAULT_PASSWORD  Account password used with TEAMVAULT_EMAIL
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request
from typing import Any


class TeamVaultMcpClient:
    """Thin JSON-RPC HTTP forwarder managing JWT authentication for stdio MCP."""

    def __init__(
        self,
        *,
        api_url: str | None = None,
        token: str | None = None,
        email: str | None = None,
        password: str | None = None,
    ) -> None:
        base = (api_url or os.getenv("TEAMVAULT_API_URL") or "http://localhost:8000").strip()
        self.api_url = base.rstrip("/")
        self.token = (token or os.getenv("TEAMVAULT_TOKEN") or "").strip()
        self.email = (email or os.getenv("TEAMVAULT_EMAIL") or "").strip()
        self.password = (password or os.getenv("TEAMVAULT_PASSWORD") or "").strip()

    def _http_post_json(
        self, path: str, body: dict[str, Any], bearer: str | None = None
    ) -> tuple[int, dict[str, Any] | None]:
        data = json.dumps(body).encode("utf-8")
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json",
        }
        if bearer:
            headers["Authorization"] = f"Bearer {bearer}"
        req = urllib.request.Request(
            f"{self.api_url}{path}",
            data=data,
            headers=headers,
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=90) as resp:
                raw = resp.read().decode("utf-8").strip()
                return resp.status, (json.loads(raw) if raw else None)
        except urllib.error.HTTPError as exc:
            raw = exc.read().decode("utf-8", errors="replace").strip()
            try:
                parsed = json.loads(raw) if raw else None
            except json.JSONDecodeError:
                parsed = {"error": {"code": exc.code, "message": raw or str(exc)}}
            return exc.code, parsed

    def ensure_token(self, force_refresh: bool = False) -> str:
        if self.token and not force_refresh:
            return self.token
        if not (self.email and self.password):
            return self.token
        status, parsed = self._http_post_json(
            "/api/v1/auth/login",
            {"email": self.email, "password": self.password},
        )
        if status == 200 and isinstance(parsed, dict) and parsed.get("access_token"):
            self.token = str(parsed["access_token"])
            return self.token
        print(f"[teamvault-mcp] Login failed (HTTP {status}): {parsed}", file=sys.stderr)
        return self.token

    def forward_rpc(self, request_obj: dict[str, Any]) -> dict[str, Any] | None:
        method = request_obj.get("method")
        req_id = request_obj.get("id")

        if isinstance(method, str) and method.startswith("notifications/") and req_id is None:
            return None

        bearer = self.ensure_token() if method == "tools/call" else (self.token or None)
        status, parsed = self._http_post_json("/mcp", request_obj, bearer=bearer)

        if status == 401 and self.email and self.password:
            bearer = self.ensure_token(force_refresh=True)
            status, parsed = self._http_post_json("/mcp", request_obj, bearer=bearer)

        if parsed is None:
            if req_id is None:
                return None
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {"code": -32603, "message": f"Empty response from /mcp (HTTP {status})"},
            }
        return parsed


def run_stdio_loop(client: TeamVaultMcpClient | None = None) -> None:
    mcp_client = client or TeamVaultMcpClient()
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            payload = json.loads(line)
        except json.JSONDecodeError as exc:
            err = {
                "jsonrpc": "2.0",
                "id": None,
                "error": {"code": -32700, "message": f"Parse error: {exc}"},
            }
            sys.stdout.write(json.dumps(err) + "\n")
            sys.stdout.flush()
            continue

        try:
            response = mcp_client.forward_rpc(payload)
        except Exception as exc:  # noqa: BLE001
            response = {
                "jsonrpc": "2.0",
                "id": payload.get("id") if isinstance(payload, dict) else None,
                "error": {"code": -32000, "message": str(exc)},
            }

        if response is not None:
            sys.stdout.write(json.dumps(response) + "\n")
            sys.stdout.flush()


if __name__ == "__main__":
    run_stdio_loop()
