from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.rate_limit import rate_limit_dependency
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_jwt_token,
    generate_reset_token,
    get_current_user,
    hash_password,
    hash_token,
    provision_user_defaults,
    verify_password,
)
from app.models.life import Category
from app.models.system import AuditLog
from app.models.user import User
from app.schemas.auth import (
    AuthResponse,
    LoginRequest,
    PasswordResetConfirmRequest,
    PasswordResetRequest,
    RefreshRequest,
    RegisterRequest,
    UserSummary,
)
from app.schemas.common import MessageResponse

router = APIRouter(prefix="/auth", tags=["Authentication"])

DEFAULT_CATEGORIES = [
    ("Study", "#38BDF8", "book-open", "learning"),
    ("Assignment", "#6366F1", "file-text", "learning"),
    ("Project", "#8B5CF6", "folder-kanban", "work"),
    ("Work", "#4F46E5", "briefcase", "work"),
    ("Meeting", "#F59E0B", "users", "work"),
    ("Personal", "#14B8A6", "sparkles", "personal"),
    ("Other", "#64748B", "tag", "general"),
    ("Deep Work", "#6366F1", "brain", "work"),
]


def _seed_default_categories(db: Session, user_id: uuid.UUID) -> None:
    existing = db.scalar(select(Category.id).where(Category.user_id == user_id).limit(1))
    if existing:
        return
    for name, color, icon, kind in DEFAULT_CATEGORIES:
        db.add(Category(user_id=user_id, name=name, color=color, icon=icon, kind=kind, is_default=True))


@router.post(
    "/register",
    response_model=AuthResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[rate_limit_dependency("auth_register", limit=20, window_seconds=60)],
)
def register(payload: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    existing = db.scalar(select(User).where(User.email == email))
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists")

    user = User(
        email=email,
        password_hash=hash_password(payload.password),
        auth_provider="local",
        is_verified=True,
        last_login_at=datetime.now(timezone.utc),
    )
    db.add(user)
    db.flush()

    provision_user_defaults(db, user, display_name=payload.display_name or email.split("@")[0])
    if user.profile:
        user.profile.timezone = payload.timezone
    _seed_default_categories(db, user.id)
    db.add(
        AuditLog(
            user_id=user.id,
            action="user_registered",
            resource_type="user",
            resource_id=str(user.id),
            ip_address=request.client.host if request.client else None,
        )
    )
    db.commit()
    db.refresh(user)

    return AuthResponse(
        access_token=create_access_token(str(user.id), user.email),
        refresh_token=create_refresh_token(str(user.id)),
        user=UserSummary.model_validate(user),
        onboarding_completed=bool(user.profile and user.profile.onboarding_completed),
    )


@router.post(
    "/login",
    response_model=AuthResponse,
    dependencies=[rate_limit_dependency("auth_login", limit=30, window_seconds=60)],
)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    user = db.scalar(select(User).where(User.email == email))
    if not user or not user.password_hash or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is deactivated")

    user.last_login_at = datetime.now(timezone.utc)
    provision_user_defaults(db, user)
    db.add(
        AuditLog(
            user_id=user.id,
            action="user_login",
            resource_type="user",
            resource_id=str(user.id),
            ip_address=request.client.host if request.client else None,
        )
    )
    db.commit()
    db.refresh(user)

    return AuthResponse(
        access_token=create_access_token(str(user.id), user.email),
        refresh_token=create_refresh_token(str(user.id)),
        user=UserSummary.model_validate(user),
        onboarding_completed=bool(user.profile and user.profile.onboarding_completed),
    )


@router.post("/refresh", response_model=AuthResponse)
def refresh_token(payload: RefreshRequest, db: Session = Depends(get_db)):
    decoded = decode_jwt_token(payload.refresh_token)
    if decoded.get("type") != "refresh":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")
    try:
        user_uuid = uuid.UUID(str(decoded.get("sub")))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Malformed refresh token") from exc

    user = db.get(User, user_uuid)
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found or inactive")

    return AuthResponse(
        access_token=create_access_token(str(user.id), user.email),
        refresh_token=create_refresh_token(str(user.id)),
        user=UserSummary.model_validate(user),
        onboarding_completed=bool(user.profile and user.profile.onboarding_completed),
    )


@router.post("/logout", response_model=MessageResponse)
def logout(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.add(
        AuditLog(
            user_id=current_user.id,
            action="user_logout",
            resource_type="user",
            resource_id=str(current_user.id),
        )
    )
    db.commit()
    return MessageResponse(message="Logged out successfully")


@router.post(
    "/password-reset/request",
    response_model=MessageResponse,
    dependencies=[rate_limit_dependency("auth_reset", limit=10, window_seconds=60)],
)
def request_password_reset(payload: PasswordResetRequest, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    user = db.scalar(select(User).where(User.email == email))
    if user:
        raw_token = generate_reset_token()
        user.reset_token_hash = hash_token(raw_token)
        user.reset_token_expires_at = datetime.now(timezone.utc) + timedelta(hours=1)
        db.add(
            AuditLog(
                user_id=user.id,
                action="password_reset_requested",
                resource_type="user",
                resource_id=str(user.id),
            )
        )
        db.commit()
    return MessageResponse(
        message="If an account with that email exists, password reset instructions have been issued."
    )


@router.post("/password-reset/confirm", response_model=MessageResponse)
def confirm_password_reset(payload: PasswordResetConfirmRequest, db: Session = Depends(get_db)):
    token_hash = hash_token(payload.token)
    now = datetime.now(timezone.utc)
    user = db.scalar(
        select(User).where(
            User.reset_token_hash == token_hash,
            User.reset_token_expires_at.is_not(None),
            User.reset_token_expires_at >= now,
        )
    )
    if not user:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired reset token")

    user.password_hash = hash_password(payload.new_password)
    user.reset_token_hash = None
    user.reset_token_expires_at = None
    db.add(
        AuditLog(
            user_id=user.id,
            action="password_reset_completed",
            resource_type="user",
            resource_id=str(user.id),
        )
    )
    db.commit()
    return MessageResponse(message="Password has been updated successfully")
