"""Cookie-session authentication and account profile endpoints."""
from __future__ import annotations

import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, ConfigDict, EmailStr, Field, model_validator
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import get_db
from app.db.models import User
from app.security.deps import get_current_user
from app.security.password_reset import reset_password_with_token
from app.security.rate_limit import enforce_rate_limit
from app.security.sessions import (
    COOKIE_NAME,
    clear_session_cookie,
    create_session,
    delete_other_sessions,
    delete_session,
    delete_user_session,
    hash_session_token,
    list_user_sessions,
    prune_expired_sessions,
    prune_expired_sessions_on_startup,
    set_session_cookie,
)
from app.services.auth_service import (
    USERNAME_PATTERN,
    authenticate_user,
    change_password,
    register_user,
    serialize_user,
    update_profile,
)


@asynccontextmanager
async def _auth_lifespan(_: object) -> AsyncIterator[None]:
    await prune_expired_sessions_on_startup()
    yield


router = APIRouter(prefix="", tags=["auth"], lifespan=_auth_lifespan)


class RegisterIn(BaseModel):
    email: EmailStr
    username: str = Field(pattern=USERNAME_PATTERN)
    password: str = Field(min_length=8, max_length=256)
    display_name: str | None = Field(default=None, max_length=160)
    invite_token: str | None = Field(default=None, max_length=256)


class LoginIn(BaseModel):
    email_or_username: str = Field(min_length=1, max_length=320)
    password: str = Field(min_length=1, max_length=256)


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=8, max_length=256)


class ResetPasswordIn(BaseModel):
    token: str = Field(min_length=16, max_length=256)
    new_password: str = Field(min_length=8, max_length=256)


class SessionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    created_at: datetime
    expires_at: datetime
    is_current: bool


class ProfileUpdateIn(BaseModel):
    display_name: str | None = Field(default=None, max_length=160)
    timezone: str | None = Field(default=None, max_length=64)
    default_location_name: str | None = None
    default_latitude: float | None = Field(default=None, ge=-90, le=90)
    default_longitude: float | None = Field(default=None, ge=-180, le=180)
    auto_attach_location: bool | None = None

    @model_validator(mode="after")
    def _validate_default_location_pair(self) -> "ProfileUpdateIn":
        provided = self.model_fields_set
        has_latitude = "default_latitude" in provided
        has_longitude = "default_longitude" in provided
        if has_latitude != has_longitude:
            raise ValueError(
                "default_latitude and default_longitude must be provided together"
            )
        if has_latitude and (self.default_latitude is None) != (
            self.default_longitude is None
        ):
            raise ValueError(
                "default_latitude and default_longitude must both be set or both null"
            )
        return self


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    username: str
    display_name: str
    is_admin: bool
    timezone: str
    default_location_name: str | None
    default_latitude: float | None
    default_longitude: float | None
    auto_attach_location: bool
    telegram_linked: bool


@router.post("/auth/register", response_model=UserOut, status_code=status.HTTP_201_CREATED)
async def register(
    payload: RegisterIn,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> dict:
    enforce_rate_limit("register", request, payload.username)
    user = await register_user(
        db,
        email=payload.email,
        username=payload.username,
        password=payload.password,
        display_name=payload.display_name,
        invite_token=payload.invite_token or request.query_params.get("invite_token"),
    )
    raw = await create_session(db, user.id)
    await db.commit()
    set_session_cookie(response, raw)
    return serialize_user(user)


@router.post("/auth/login", response_model=UserOut)
async def login(
    payload: LoginIn,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> dict:
    enforce_rate_limit("login", request, payload.email_or_username)
    user = await authenticate_user(db, payload.email_or_username, payload.password)
    await prune_expired_sessions(db)
    raw = await create_session(db, user.id)
    await db.commit()
    set_session_cookie(response, raw)
    return serialize_user(user)


@router.post("/auth/logout")
async def logout(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> dict:
    await delete_session(db, request.cookies.get(COOKIE_NAME))
    await db.commit()
    clear_session_cookie(response)
    return {"ok": True}


@router.post("/auth/change-password")
async def change_my_password(
    payload: ChangePasswordIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    await change_password(
        db,
        user,
        current_password=payload.current_password,
        new_password=payload.new_password,
        keep_session_raw=request.cookies.get(COOKIE_NAME),
    )
    await db.commit()
    return {"ok": True}


@router.post("/auth/reset-password")
async def reset_password(
    payload: ResetPasswordIn,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> dict:
    await reset_password_with_token(db, payload.token, payload.new_password)
    await db.commit()
    clear_session_cookie(response)
    return {"ok": True}


@router.get("/me/sessions", response_model=list[SessionOut])
async def get_my_sessions(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[dict]:
    raw = request.cookies.get(COOKIE_NAME)
    current_hash = hash_session_token(raw) if raw else None
    sessions = await list_user_sessions(db, user.id, keep_hash=current_hash)
    payload = [
        {
            "id": session.token_hash,
            "created_at": session.created_at,
            "expires_at": session.expires_at,
            "is_current": current_hash == session.token_hash,
        }
        for session in sessions
    ]
    await db.commit()
    return payload


@router.delete("/me/sessions/{session_id}")
async def revoke_my_session(
    session_id: str,
    request: Request,
    response: Response,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    raw = request.cookies.get(COOKIE_NAME)
    is_current = raw is not None and hash_session_token(raw) == session_id
    deleted = await delete_user_session(db, user.id, session_id)
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Session not found"
        )
    await db.commit()
    if is_current:
        clear_session_cookie(response)
    return {"ok": True}


@router.post("/me/sessions/revoke-others")
async def revoke_other_sessions(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    revoked = await delete_other_sessions(db, user.id, request.cookies.get(COOKIE_NAME))
    await db.commit()
    return {"ok": True, "revoked": revoked}


@router.get("/me", response_model=UserOut)
async def read_me(user: User = Depends(get_current_user)) -> dict:
    return serialize_user(user)


@router.patch("/me", response_model=UserOut)
async def patch_me(
    payload: ProfileUpdateIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    changes = payload.model_dump(exclude_unset=True)
    await update_profile(db, user, changes)
    await db.commit()
    return serialize_user(user)
