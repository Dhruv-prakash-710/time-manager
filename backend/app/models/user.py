from __future__ import annotations

import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, JSONType
from app.models.base import UUIDTimestampMixin


class User(UUIDTimestampMixin, Base):
    __tablename__ = "users"

    email: Mapped[str] = mapped_column(String(320), unique=True, index=True, nullable=False)
    password_hash: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    auth_provider: Mapped[str] = mapped_column(String(32), default="local", nullable=False)
    external_auth_id: Mapped[Optional[str]] = mapped_column(String(128), unique=True, nullable=True, index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    reset_token_hash: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    reset_token_expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_login_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    profile: Mapped[Optional["UserProfile"]] = relationship(
        back_populates="user", uselist=False, cascade="all, delete-orphan"
    )
    preferences: Mapped[Optional["UserPreference"]] = relationship(
        back_populates="user", uselist=False, cascade="all, delete-orphan"
    )
    subscription: Mapped[Optional["Subscription"]] = relationship(
        back_populates="user", uselist=False, cascade="all, delete-orphan"
    )


class UserProfile(UUIDTimestampMixin, Base):
    __tablename__ = "user_profiles"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True
    )
    display_name: Mapped[str] = mapped_column(String(120), default="", nullable=False)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC", nullable=False)
    lifestyle_role: Mapped[str] = mapped_column(String(64), default="student", nullable=False)
    daily_available_hours: Mapped[float] = mapped_column(Float, default=6.0, nullable=False)
    preferred_time: Mapped[str] = mapped_column(String(32), default="morning", nullable=False)
    planning_style: Mapped[str] = mapped_column(String(32), default="balanced", nullable=False)
    work_start_hour: Mapped[int] = mapped_column(Integer, default=9, nullable=False)
    work_end_hour: Mapped[int] = mapped_column(Integer, default=17, nullable=False)
    life_categories: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)
    fixed_commitments: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)
    onboarding_completed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    onboarding_completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped["User"] = relationship(back_populates="profile")


class UserPreference(UUIDTimestampMixin, Base):
    __tablename__ = "user_preferences"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True
    )
    theme: Mapped[str] = mapped_column(String(16), default="light", nullable=False)
    default_focus_minutes: Mapped[int] = mapped_column(Integer, default=45, nullable=False)
    default_break_minutes: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    buffer_minutes_between_tasks: Mapped[int] = mapped_column(Integer, default=10, nullable=False)
    auto_daily_briefing: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    auto_weekly_report: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    auto_deadline_reminders: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    auto_routine_analysis: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    require_approval_for_schedule_changes: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    ai_personalization_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    notification_channels: Mapped[dict] = mapped_column(
        JSONType, default=lambda: {"in_app": True, "email": False}, nullable=False
    )

    user: Mapped["User"] = relationship(back_populates="preferences")


class Subscription(UUIDTimestampMixin, Base):
    __tablename__ = "subscriptions"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), unique=True, nullable=False, index=True
    )
    plan_tier: Mapped[str] = mapped_column(String(32), default="free_beta", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="active", nullable=False)
    ai_monthly_quota: Mapped[int] = mapped_column(Integer, default=1500, nullable=False)
    current_period_start: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    current_period_end: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    metadata_json: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)

    user: Mapped["User"] = relationship(back_populates="subscription")
