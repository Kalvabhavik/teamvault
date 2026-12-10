"""Authentication endpoints: register, login, and current user profile."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from app.core.errors import AppError, ErrorCode
from app.core.security import create_access_token, hash_password, verify_password
from app.dependencies import ServiceContainer, get_container, get_current_user
from app.schemas.auth import AuthResponse, LoginRequest, RegisterRequest, UserOut

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


def _to_user_out(row: dict[str, Any]) -> UserOut:
    return UserOut(
        id=row["id"],
        email=row["email"],
        display_name=row["display_name"],
        created_at=row["created_at"],
    )


@router.post("/register", response_model=AuthResponse, status_code=201)
async def register(
    body: RegisterRequest,
    container: ServiceContainer = Depends(get_container),
) -> AuthResponse:
    """Register a new user account and issue a JWT bearer token."""
    pw_hash = hash_password(body.password)
    user_row = await container.postgres.create_user(
        email=body.email.lower(),
        password_hash=pw_hash,
        display_name=body.display_name,
    )
    token = create_access_token(
        user_id=user_row["id"],
        email=user_row["email"],
        settings=container.settings,
    )
    return AuthResponse(access_token=token, user=_to_user_out(user_row))


@router.post("/login", response_model=AuthResponse, status_code=200)
async def login(
    body: LoginRequest,
    container: ServiceContainer = Depends(get_container),
) -> AuthResponse:
    """Authenticate an existing user and issue a JWT bearer token."""
    user_row = await container.postgres.get_user_by_email(body.email.lower())
    if user_row is None or not verify_password(body.password, user_row["password_hash"]):
        raise AppError(
            status_code=401,
            code=ErrorCode.UNAUTHORIZED,
            message="Invalid email or password.",
        )
    token = create_access_token(
        user_id=user_row["id"],
        email=user_row["email"],
        settings=container.settings,
    )
    return AuthResponse(access_token=token, user=_to_user_out(user_row))


@router.get("/me", response_model=UserOut, status_code=200)
async def me(
    current_user: dict[str, Any] = Depends(get_current_user),
) -> UserOut:
    """Return the authenticated caller's profile."""
    return _to_user_out(current_user)
