"""Persistent ChatGPT-style conversation history endpoints."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response

from app.core.errors import AppError, ErrorCode
from app.dependencies import ServiceContainer, get_container, get_current_user
from app.schemas.conversations import (
    AppendConversationMessageRequest,
    ConversationDetailResponse,
    ConversationListResponse,
    ConversationMessageOut,
    ConversationOut,
    CreateConversationRequest,
    RenameConversationRequest,
)
from app.services.pep import PolicyEnforcementPoint

router = APIRouter(prefix="/api/v1/conversations", tags=["conversations"])


def _to_conv_out(row: dict[str, Any]) -> ConversationOut:
    return ConversationOut(
        id=row["id"],
        team_id=row["team_id"],
        user_id=row["user_id"],
        title=row["title"],
        created_at=row["created_at"],
        updated_at=row["updated_at"],
    )


def _to_msg_out(row: dict[str, Any]) -> ConversationMessageOut:
    return ConversationMessageOut(
        id=row["id"],
        conversation_id=row["conversation_id"],
        role=row["role"],
        content=row["content"],
        citations=list(row.get("citations_json") or []),
        locked_documents=list(row.get("locked_docs_json") or []),
        crag_meta=row.get("crag_meta_json"),
        created_at=row["created_at"],
    )


async def _require_owned_conversation(
    *, conv_id: UUID, user_id: UUID, container: ServiceContainer
) -> dict[str, Any]:
    conv = await container.postgres.get_conversation_by_id(conv_id)
    if conv is None or conv["user_id"] != user_id:
        raise AppError(
            status_code=404,
            code=ErrorCode.NOT_FOUND,
            message="Conversation not found.",
        )
    return conv


@router.get("", response_model=ConversationListResponse)
async def list_conversations(
    team_id: UUID = Query(...),
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> ConversationListResponse:
    pep = PolicyEnforcementPoint(postgres=container.postgres, openfga=container.openfga)
    await pep.require_team_member(team_id=team_id, user_id=current_user["id"])
    rows = await container.postgres.list_conversations(
        team_id=team_id, user_id=current_user["id"]
    )
    return ConversationListResponse(conversations=[_to_conv_out(r) for r in rows])


@router.post("", response_model=ConversationOut, status_code=201)
async def create_conversation(
    body: CreateConversationRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> ConversationOut:
    pep = PolicyEnforcementPoint(postgres=container.postgres, openfga=container.openfga)
    await pep.require_team_member(team_id=body.team_id, user_id=current_user["id"])
    created = await container.postgres.create_conversation(
        team_id=body.team_id,
        user_id=current_user["id"],
        title=body.title.strip() or "New Chat",
    )
    return _to_conv_out(created)


@router.get("/{id}", response_model=ConversationDetailResponse)
async def get_conversation(
    id: UUID,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> ConversationDetailResponse:
    conv = await _require_owned_conversation(
        conv_id=id, user_id=current_user["id"], container=container
    )
    msgs = await container.postgres.list_conversation_messages(conversation_id=id)
    return ConversationDetailResponse(
        conversation=_to_conv_out(conv),
        messages=[_to_msg_out(m) for m in msgs],
    )


@router.patch("/{id}", response_model=ConversationOut)
async def rename_conversation(
    id: UUID,
    body: RenameConversationRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> ConversationOut:
    await _require_owned_conversation(
        conv_id=id, user_id=current_user["id"], container=container
    )
    updated = await container.postgres.rename_conversation(
        conv_id=id, title=body.title.strip()
    )
    if updated is None:
        raise AppError(
            status_code=404,
            code=ErrorCode.NOT_FOUND,
            message="Conversation not found.",
        )
    return _to_conv_out(updated)


@router.delete("/{id}", status_code=204)
async def delete_conversation(
    id: UUID,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> Response:
    await _require_owned_conversation(
        conv_id=id, user_id=current_user["id"], container=container
    )
    await container.postgres.delete_conversation(conv_id=id)
    return Response(status_code=204)


@router.post("/{id}/messages", response_model=ConversationMessageOut, status_code=201)
async def append_conversation_message(
    id: UUID,
    body: AppendConversationMessageRequest,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
) -> ConversationMessageOut:
    await _require_owned_conversation(
        conv_id=id, user_id=current_user["id"], container=container
    )
    saved = await container.postgres.append_conversation_message(
        conversation_id=id,
        role=body.role,
        content=body.content,
        citations_json=body.citations,
        locked_docs_json=body.locked_documents,
        crag_meta_json=body.crag_meta,
    )
    return _to_msg_out(saved)
