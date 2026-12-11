"""OpenFGA Policy Decision Point (PDP) async client wrapper."""

from __future__ import annotations

import logging
from datetime import UTC, datetime
from uuid import UUID

from openfga_sdk.client import ClientConfiguration, OpenFgaClient
from openfga_sdk.client.models import (
    ClientCheckRequest,
    ClientListObjectsRequest,
    ClientTuple,
    ClientWriteRequest,
)
from openfga_sdk.exceptions import ApiException
from openfga_sdk.models import RelationshipCondition

from app.core.config import Settings

logger = logging.getLogger("teamvault.openfga")


def _rfc3339_utc(dt: datetime | None = None) -> str:
    target = (dt or datetime.now(UTC)).astimezone(UTC)
    return target.isoformat().replace("+00:00", "Z")


class OpenFGAStore:
    """Async OpenFGA client handling team memberships, document visibility, and TTL grants."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._client: OpenFgaClient | None = None

    async def open(self) -> None:
        if self._client is None:
            config = ClientConfiguration(
                api_url=self._settings.openfga_api_url,
                store_id=self._settings.openfga_store_id or None,
                authorization_model_id=self._settings.openfga_model_id or None,
            )
            self._client = OpenFgaClient(config)

    async def close(self) -> None:
        if self._client is not None:
            await self._client.close()
            self._client = None

    async def _ensure_client(self) -> OpenFgaClient:
        if self._client is None:
            await self.open()
        assert self._client is not None
        if not self._client.get_store_id():
            stores = await self._client.list_stores()
            for store in stores.stores or []:
                if store.name == self._settings.openfga_store_name:
                    self._client.set_store_id(store.id)
                    break
        if self._client.get_store_id() and not self._client.get_authorization_model_id():
            latest = await self._client.read_latest_authorization_model()
            if latest and latest.authorization_model:
                self._client.set_authorization_model_id(latest.authorization_model.id)
        return self._client

    async def _safe_write(self, tuples: list[ClientTuple]) -> None:
        client = await self._ensure_client()
        for tup in tuples:
            try:
                await client.write(ClientWriteRequest(writes=[tup]))
            except ApiException as exc:
                msg = str(exc).lower()
                if "already exists" in msg or "cannot write a tuple" in msg:
                    continue
                raise

    async def _safe_delete(self, tuples: list[ClientTuple]) -> None:
        client = await self._ensure_client()
        for tup in tuples:
            try:
                await client.write(ClientWriteRequest(deletes=[tup]))
            except ApiException as exc:
                msg = str(exc).lower()
                if "cannot delete a tuple which does not exist" in msg or "not found" in msg:
                    continue
                raise

    async def write_team_membership(
        self, *, team_id: UUID, user_id: UUID, role: str
    ) -> None:
        relation = "admin" if role == "admin" else "member"
        await self._safe_write(
            [
                ClientTuple(
                    user=f"user:{user_id}",
                    relation=relation,
                    object=f"team:{team_id}",
                )
            ]
        )

    async def write_document_initial_tuples(
        self, *, doc_id: UUID, team_id: UUID, owner_id: UUID, visibility: str
    ) -> None:
        tuples = [
            ClientTuple(
                user=f"user:{owner_id}",
                relation="owner",
                object=f"document:{doc_id}",
            ),
            ClientTuple(
                user=f"team:{team_id}",
                relation="team",
                object=f"document:{doc_id}",
            ),
        ]
        if visibility == "public":
            tuples.append(
                ClientTuple(
                    user=f"team:{team_id}#member",
                    relation="public_viewer",
                    object=f"document:{doc_id}",
                )
            )
        await self._safe_write(tuples)

    async def set_document_public_visibility(
        self, *, doc_id: UUID, team_id: UUID, is_public: bool
    ) -> None:
        tup = ClientTuple(
            user=f"team:{team_id}#member",
            relation="public_viewer",
            object=f"document:{doc_id}",
        )
        if is_public:
            await self._safe_write([tup])
        else:
            await self._safe_delete([tup])

    async def grant_approved_viewer(
        self, *, doc_id: UUID, user_id: UUID, expires_at: datetime | None
    ) -> None:
        # Remove any prior grant tuple (conditional or unconditional) before writing new grant
        await self._safe_delete(
            [
                ClientTuple(
                    user=f"user:{user_id}",
                    relation="approved_viewer",
                    object=f"document:{doc_id}",
                )
            ]
        )
        condition = None
        if expires_at is not None:
            condition = RelationshipCondition(
                name="non_expired_grant",
                context={"grant_expiry": _rfc3339_utc(expires_at)},
            )
        await self._safe_write(
            [
                ClientTuple(
                    user=f"user:{user_id}",
                    relation="approved_viewer",
                    object=f"document:{doc_id}",
                    condition=condition,
                )
            ]
        )

    async def list_viewable_documents(
        self, *, user_id: UUID, at_time: datetime | None = None
    ) -> set[UUID]:
        client = await self._ensure_client()
        resp = await client.list_objects(
            ClientListObjectsRequest(
                user=f"user:{user_id}",
                relation="viewer",
                type="document",
                context={"current_time": _rfc3339_utc(at_time)},
            )
        )
        doc_ids: set[UUID] = set()
        for obj in resp.objects or []:
            if obj.startswith("document:"):
                try:
                    doc_ids.add(UUID(obj.split(":", 1)[1]))
                except ValueError:
                    continue
        return doc_ids

    async def check_document_viewer(
        self, *, user_id: UUID, doc_id: UUID, at_time: datetime | None = None
    ) -> bool:
        client = await self._ensure_client()
        resp = await client.check(
            ClientCheckRequest(
                user=f"user:{user_id}",
                relation="viewer",
                object=f"document:{doc_id}",
                context={"current_time": _rfc3339_utc(at_time)},
            )
        )
        return bool(resp.allowed)
