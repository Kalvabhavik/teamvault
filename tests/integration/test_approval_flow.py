"""Phase 6 End-to-End Approval Loop & Expiring Grant Integration Tests.

Tests the collaborative permission workflow defined in `contracts/api_contract.md`:
  1. Upload public + private discoverable documents
  2. Query returns grounded public answer + locked discovery card (`NONE`)
  3. Request access (`201` -> deduplicated `200`) + inbox/sent visibility
  4. Owner approve (permanent) -> re-run Q&A reveals private answer + citations
  5. Owner approve (expiring TTL) -> works before expiry -> fails closed after expiry
  6. Owner deny -> stays locked (`DENIED`)
  7. Visibility toggle (`public` -> `private`) -> immediately revokes viewer access
"""

from __future__ import annotations

import pytest

from tests._harness import ApiDriver, require_backend_app
from tests.conftest import make_unique_email


@pytest.fixture
async def approval_world(prompt_spy):
    client, app = require_backend_app(prompt_spy=prompt_spy)
    api = ApiDriver(client, app=app)

    try:
        alice = await api.register(make_unique_email("alice-app"), "StrongPass!123", "Alice Owner")
        bob = await api.register(make_unique_email("bob-app"), "StrongPass!123", "Bob Member")
        alice_tok = alice["access_token"]
        bob_tok = bob["access_token"]

        team = await api.create_team(alice_tok, "Distributed Systems Capstone")
        team_id = team["id"]
        await api.add_member(alice_tok, team_id, bob["user"]["email"], role="member")

        pub_doc = await api.upload_text_document(
            alice_tok,
            team_id,
            title="Public Architecture Guide",
            filename="public_guide.txt",
            content="The API gateway runs FastAPI on port 8000 and streams SSE events.",
            visibility="public",
            discoverable=False,
        )
        priv_perm_doc = await api.upload_text_document(
            alice_tok,
            team_id,
            title="Private Production Secrets Runbook",
            filename="priv_perm.txt",
            content="Production failover token rotation cadence is every 30 days via Vault-Alpha.",
            visibility="private",
            discoverable=True,
        )
        priv_ttl_doc = await api.upload_text_document(
            alice_tok,
            team_id,
            title="Temporary Incident War Room Notes",
            filename="priv_ttl.txt",
            content="Incident bridge pin is 492018 and backup cluster is eu-west-2b.",
            visibility="private",
            discoverable=True,
        )

        yield {
            "api": api,
            "app": app,
            "team_id": team_id,
            "alice": alice,
            "bob": bob,
            "alice_tok": alice_tok,
            "bob_tok": bob_tok,
            "pub_doc": pub_doc,
            "priv_perm_doc": priv_perm_doc,
            "priv_ttl_doc": priv_ttl_doc,
        }
    finally:
        await client.aclose()


@pytest.mark.asyncio
async def test_full_permanent_approval_and_rerun_flow(approval_world) -> None:
    """Upload -> locked query -> request -> dedup -> approve -> re-run reveals private citations."""
    w = approval_world
    api: ApiDriver = w["api"]
    priv_id = w["priv_perm_doc"]["id"]

    # 1. Before approval: public answer + locked card with status NONE
    before = await api.query_qa(
        w["bob_tok"],
        w["team_id"],
        "What port does the API gateway run on and what is the token rotation cadence?",
    )
    assert "Vault-Alpha" not in before["answer"]
    assert all(c["doc_id"] != priv_id for c in before["citations"])
    locked_map = {d["doc_id"]: d for d in before["locked_documents"]}
    assert priv_id in locked_map
    assert locked_map[priv_id]["request_status"] == "NONE"

    # 2. Request access -> 201 Created, then duplicate -> 200 OK (same ID)
    r1 = await api.create_access_request(
        w["bob_tok"], priv_id, reason="Need rotation cadence for lab report"
    )
    assert r1.status_code == 201, r1.text
    req_data = r1.json()
    assert req_data["status"] == "PENDING"
    req_id = req_data["id"]

    r2 = await api.create_access_request(w["bob_tok"], priv_id, reason="Duplicate click")
    assert r2.status_code == 200, r2.text
    assert r2.json()["id"] == req_id

    # 3. Check inbox & sent lists
    inbox = await api.get_inbox(w["alice_tok"], team_id=w["team_id"], status="PENDING")
    assert any(item["id"] == req_id for item in inbox["requests"])
    sent = await api.get_sent(w["bob_tok"], team_id=w["team_id"], status="PENDING")
    assert any(item["id"] == req_id for item in sent["requests"])

    # 4. Non-owner Bob cannot approve his own request
    forbidden = await api.decide_access_request(w["bob_tok"], req_id, "approve")
    assert forbidden.status_code == 403

    # 5. Owner Alice approves permanently
    approved = await api.decide_access_request(
        w["alice_tok"], req_id, "approve", expires_in_hours=None
    )
    assert approved.status_code == 200, approved.text
    approved_body = approved.json()
    assert approved_body["status"] == "APPROVED"
    assert approved_body["expires_at"] is None

    # 6. Double-decision returns 409 Conflict
    conflict = await api.decide_access_request(w["alice_tok"], req_id, "deny")
    assert conflict.status_code == 409

    # 7. Re-run Q&A as Bob: private doc is now cited and no longer locked
    after = await api.query_qa(
        w["bob_tok"],
        w["team_id"],
        "What is the production failover token rotation cadence and vault name?",
    )
    cited_ids = {c["doc_id"] for c in after["citations"]}
    assert priv_id in cited_ids, f"Expected private doc citation after approval, got {after['citations']}"
    assert all(d["doc_id"] != priv_id for d in after["locked_documents"])


@pytest.mark.asyncio
async def test_expiring_ttl_grant_fails_closed_after_expiry(approval_world) -> None:
    """Expiring grant allows access within TTL and fails closed once grant_expiry passes."""
    w = approval_world
    api: ApiDriver = w["api"]
    ttl_doc_id = w["priv_ttl_doc"]["id"]

    req_resp = await api.create_access_request(
        w["bob_tok"], ttl_doc_id, reason="Temporary incident response"
    )
    assert req_resp.status_code in (200, 201)
    req_id = req_resp.json()["id"]

    decided = await api.decide_access_request(
        w["alice_tok"], req_id, "approve", expires_in_hours=24
    )
    assert decided.status_code == 200, decided.text
    body = decided.json()
    assert body["status"] == "APPROVED"
    assert body["expires_at"] is not None

    # Active grant: Bob can cite the TTL doc
    active_qa = await api.query_qa(
        w["bob_tok"], w["team_id"], "What is the incident bridge pin and backup cluster?"
    )
    assert any(c["doc_id"] == ttl_doc_id for c in active_qa["citations"])

    # Stage 2 will attach the backend's clock / OpenFGA expiry helper on w["app"]
    # so we test real fail-closed expiration without sleeping 24 hours.
    advance_clock = getattr(w["app"], "_test_advance_hours", None) if w["app"] else None
    if callable(advance_clock):
        advance_clock(25)
        expired_qa = await api.query_qa(
            w["bob_tok"], w["team_id"], "What is the incident bridge pin and backup cluster?"
        )
        assert "492018" not in expired_qa["answer"]
        assert all(c["doc_id"] != ttl_doc_id for c in expired_qa["citations"])
        locked_ids = {d["doc_id"]: d for d in expired_qa["locked_documents"]}
        assert ttl_doc_id in locked_ids
        assert locked_ids[ttl_doc_id]["request_status"] != "APPROVED"


@pytest.mark.asyncio
async def test_denial_and_visibility_toggle_revoke_access(approval_world) -> None:
    """Denied requests stay locked; toggling public -> private revokes teammate access."""
    w = approval_world
    api: ApiDriver = w["api"]

    # Deny request on priv_ttl_doc
    req_resp = await api.create_access_request(w["bob_tok"], w["priv_ttl_doc"]["id"], reason="Please")
    req_id = req_resp.json()["id"]
    deny_resp = await api.decide_access_request(w["alice_tok"], req_id, "deny")
    assert deny_resp.status_code == 200
    assert deny_resp.json()["status"] == "DENIED"

    qa_denied = await api.query_qa(
        w["bob_tok"], w["team_id"], "What is the incident bridge pin?"
    )
    assert "492018" not in qa_denied["answer"]
    assert all(c["doc_id"] != w["priv_ttl_doc"]["id"] for c in qa_denied["citations"])

    # Toggle pub_doc from public -> private (discoverable=True)
    pub_id = w["pub_doc"]["id"]
    toggled = await api.update_visibility(w["alice_tok"], pub_id, "private", True)
    assert toggled.status_code == 200, toggled.text
    assert toggled.json()["visibility"] == "private"
    assert toggled.json()["discoverable"] is True

    # Bob should immediately lose access to pub_doc
    qa_after_toggle = await api.query_qa(
        w["bob_tok"], w["team_id"], "What port does the API gateway run on?"
    )
    assert all(c["doc_id"] != pub_id for c in qa_after_toggle["citations"])
