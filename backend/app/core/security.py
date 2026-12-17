from __future__ import annotations

import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

import bcrypt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db, set_rls_user_context
from app.models.user import Subscription, User, UserPreference, UserProfile

bearer_scheme = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))
    except ValueError:
        return False


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def generate_reset_token() -> str:
    return secrets.token_urlsafe(32)


def create_access_token(user_id: str, email: str, expires_delta: Optional[timedelta] = None) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    expire = now + (expires_delta or timedelta(minutes=settings.access_token_expire_minutes))
    payload = {
        "sub": str(user_id),
        "email": email,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    return jwt.encode(payload, settings.secret_key, algorithm=settings.jwt_algorithm)


def create_refresh_token(user_id: str) -> str:
    settings = get_settings()
    now = datetime.now(timezone.utc)
    expire = now + timedelta(days=settings.refresh_token_expire_days)
    payload = {
        "sub": str(user_id),
        "type": "refresh",
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    return jwt.encode(payload, settings.secret_key, algorithm=settings.jwt_algorithm)


def decode_jwt_token(token: str) -> dict:
    settings = get_settings()
    secret = settings.supabase_jwt_secret if (settings.auth_mode == "supabase" and settings.supabase_jwt_secret) else settings.secret_key
    try:
        options = {"verify_aud": False} if settings.auth_mode == "supabase" else {}
        return jwt.decode(token, secret, algorithms=[settings.jwt_algorithm], options=options)
    except JWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc


def provision_user_defaults(db: Session, user: User, display_name: str = "") -> None:
    if not user.profile:
        db.add(UserProfile(user_id=user.id, display_name=display_name or user.email.split("@")[0]))
    if not user.preferences:
        db.add(UserPreference(user_id=user.id))
    if not user.subscription:
        db.add(Subscription(user_id=user.id))


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials required",
            headers={"WWW-Authenticate": "Bearer"},
        )

    payload = decode_jwt_token(credentials.credentials)
    sub = payload.get("sub")
    if not sub:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Token missing subject")

    settings = get_settings()
    user: Optional[User] = None

    if settings.auth_mode == "supabase":
        user = db.scalar(select(User).where(User.external_auth_id == sub))
        if not user and payload.get("email"):
            user = db.scalar(select(User).where(User.email == payload["email"].lower()))
            if user:
                user.external_auth_id = sub
                user.auth_provider = "supabase"
                db.commit()
        if not user and payload.get("email"):
            user = User(
                email=payload["email"].lower(),
                auth_provider="supabase",
                external_auth_id=sub,
                is_verified=True,
            )
            db.add(user)
            db.flush()
            provision_user_defaults(db, user)
            db.commit()
            db.refresh(user)
    else:
        if payload.get("type") not in (None, "access"):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token type")
        try:
            user_uuid = uuid.UUID(str(sub))
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Malformed token subject") from exc
        user = db.get(User, user_uuid)

    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found or inactive")

    set_rls_user_context(db, str(user.id))
    return user
