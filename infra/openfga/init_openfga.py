#!/usr/bin/env python3
"""Idempotent OpenFGA store and authorization model initializer for TeamVault.

Creates or reuses the configured OpenFGA store (default: `teamvault`) and
uploads the Schema 1.1 authorization model corresponding to `model.fga`
only if the latest stored model differs.
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

MODEL_FGA_PATH = Path(__file__).resolve().parent / "model.fga"

# Exact OpenFGA Schema 1.1 JSON representation of `infra/openfga/model.fga`
AUTHORIZATION_MODEL_JSON: dict = {
    "schema_version": "1.1",
    "type_definitions": [
        {"type": "user"},
        {
            "type": "team",
            "relations": {
                "admin": {"this": {}},
                "member": {
                    "union": {
                        "child": [
                            {"this": {}},
                            {"computedUserset": {"relation": "admin"}},
                        ]
                    }
                },
            },
            "metadata": {
                "relations": {
                    "admin": {"directly_related_user_types": [{"type": "user"}]},
                    "member": {"directly_related_user_types": [{"type": "user"}]},
                }
            },
        },
        {
            "type": "document",
            "relations": {
                "team": {"this": {}},
                "team_member": {
                    "tupleToUserset": {
                        "tupleset": {"relation": "team"},
                        "computedUserset": {"relation": "member"},
                    }
                },
                "owner": {"this": {}},
                "public_viewer": {"this": {}},
                "approved_viewer": {"this": {}},
                "viewer": {
                    "intersection": {
                        "child": [
                            {
                                "union": {
                                    "child": [
                                        {"computedUserset": {"relation": "owner"}},
                                        {"computedUserset": {"relation": "public_viewer"}},
                                        {"computedUserset": {"relation": "approved_viewer"}},
                                    ]
                                }
                            },
                            {"computedUserset": {"relation": "team_member"}},
                        ]
                    }
                },
            },
            "metadata": {
                "relations": {
                    "team": {"directly_related_user_types": [{"type": "team"}]},
                    "team_member": {"directly_related_user_types": []},
                    "owner": {"directly_related_user_types": [{"type": "user"}]},
                    "public_viewer": {
                        "directly_related_user_types": [
                            {"type": "team", "relation": "member"}
                        ]
                    },
                    "approved_viewer": {
                        "directly_related_user_types": [
                            {"type": "user"},
                            {"type": "user", "condition": "non_expired_grant"},
                        ]
                    },
                    "viewer": {"directly_related_user_types": []},
                }
            },
        },
    ],
    "conditions": {
        "non_expired_grant": {
            "name": "non_expired_grant",
            "expression": "current_time < grant_expiry",
            "parameters": {
                "current_time": {"type_name": "TYPE_NAME_TIMESTAMP"},
                "grant_expiry": {"type_name": "TYPE_NAME_TIMESTAMP"},
            },
        }
    },
}


def _http_json(method: str, url: str, payload: dict | None = None) -> tuple[int, dict]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json"},
        method=method,
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8")
        raise RuntimeError(f"OpenFGA HTTP {err.code} on {method} {url}: {raw}") from err


def ensure_store(api_url: str, store_name: str) -> str:
    """Find an existing OpenFGA store by name or create a new one."""
    base = api_url.rstrip("/")
    continuation_token = ""
    while True:
        query = f"?continuation_token={continuation_token}" if continuation_token else ""
        _, data = _http_json("GET", f"{base}/stores{query}")
        for store in data.get("stores", []):
            if store.get("name") == store_name:
                store_id = store["id"]
                print(f"[skip] Found existing OpenFGA store '{store_name}' (id={store_id})")
                return store_id
        continuation_token = data.get("continuation_token", "")
        if not continuation_token:
            break

    _, created = _http_json("POST", f"{base}/stores", {"name": store_name})
    store_id = created["id"]
    print(f"[create] Created OpenFGA store '{store_name}' (id={store_id})")
    return store_id


def ensure_model(api_url: str, store_id: str) -> str:
    """Upload the authorization model if it differs from the latest model."""
    base = api_url.rstrip("/")
    _, models_resp = _http_json(
        "GET", f"{base}/stores/{store_id}/authorization-models?page_size=1"
    )
    existing_models = models_resp.get("authorization_models", [])
    if existing_models:
        latest = existing_models[0]
        if (
            latest.get("schema_version") == AUTHORIZATION_MODEL_JSON["schema_version"]
            and latest.get("type_definitions") == AUTHORIZATION_MODEL_JSON["type_definitions"]
            and latest.get("conditions") == AUTHORIZATION_MODEL_JSON["conditions"]
        ):
            model_id = latest["id"]
            print(f"[skip] Latest OpenFGA model already matches model.fga (id={model_id})")
            return model_id

    _, created = _http_json(
        "POST",
        f"{base}/stores/{store_id}/authorization-models",
        AUTHORIZATION_MODEL_JSON,
    )
    model_id = created["authorization_model_id"]
    print(f"[create] Uploaded OpenFGA authorization model (id={model_id})")
    return model_id


def init_openfga() -> tuple[str, str]:
    """Initialize OpenFGA store and authorization model idempotently."""
    if not MODEL_FGA_PATH.exists():
        raise FileNotFoundError(f"Missing OpenFGA model file: {MODEL_FGA_PATH}")

    api_url = os.getenv("OPENFGA_API_URL", "http://localhost:8080")
    store_name = os.getenv("OPENFGA_STORE_NAME", "teamvault")

    store_id = ensure_store(api_url, store_name)
    model_id = ensure_model(api_url, store_id)
    print(f"OPENFGA_STORE_ID={store_id}")
    print(f"OPENFGA_MODEL_ID={model_id}")
    return store_id, model_id


def main() -> int:
    try:
        init_openfga()
        return 0
    except Exception as exc:  # noqa: BLE001
        print(f"OpenFGA init error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
