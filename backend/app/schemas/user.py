from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, EmailStr, Field


class FixedCommitmentInput(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    days: List[int] = Field(default_factory=lambda: [0, 1, 2, 3, 4])  # 0=Mon..6=Sun
    start_hour: int = Field(ge=0, le=23)
    start_minute: int = Field(default=0, ge=0, le=59)
    end_hour: int = Field(ge=0, le=23)
    end_minute: int = Field(default=0, ge=0, le=59)


class CustomCategoryInput(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    color: str = Field(default="#6366F1", max_length=16)
    icon: str = Field(default="clock", max_length=40)
    kind: str = Field(default="general", max_length=32)


class InitialGoalInput(BaseModel):
    title: str = Field(min_length=1, max_length=180)
    target_date: Optional[date] = None
    target_hours_per_week: float = Field(default=5.0, ge=0.5, le=80.0)


class OnboardingRequest(BaseModel):
    display_name: str = Field(min_length=1, max_length=120)
    timezone: str = Field(default="UTC", max_length=64)
    lifestyle_role: str = Field(default="student", max_length=64)  # student | professional
    daily_available_hours: float = Field(default=6.0, ge=1.0, le=16.0)
    preferred_time: str = Field(default="morning", max_length=32)  # morning | afternoon | evening | flexible
    life_categories: List[str] = Field(default_factory=list)
    personal_goals: List[InitialGoalInput] = Field(default_factory=list)
    work_start_hour: int = Field(default=9, ge=0, le=23)
    work_end_hour: int = Field(default=17, ge=1, le=24)
    fixed_commitments: List[FixedCommitmentInput] = Field(default_factory=list)
    planning_style: str = Field(default="balanced", max_length=32)
    custom_categories: List[CustomCategoryInput] = Field(default_factory=list)


class UserProfileResponse(BaseModel):
    id: uuid.UUID
    user_id: uuid.UUID
    display_name: str
    timezone: str
    lifestyle_role: str
    daily_available_hours: float
    preferred_time: str
    planning_style: str
    work_start_hour: int
    work_end_hour: int
    life_categories: List[str]
    fixed_commitments: List[Dict[str, Any]]
    onboarding_completed: bool
    onboarding_completed_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class UserProfileUpdate(BaseModel):
    display_name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    timezone: Optional[str] = Field(default=None, max_length=64)
    lifestyle_role: Optional[str] = Field(default=None, max_length=64)
    daily_available_hours: Optional[float] = Field(default=None, ge=1.0, le=16.0)
    preferred_time: Optional[str] = Field(default=None, max_length=32)
    planning_style: Optional[str] = Field(default=None, max_length=32)
    work_start_hour: Optional[int] = Field(default=None, ge=0, le=23)
    work_end_hour: Optional[int] = Field(default=None, ge=1, le=24)
    life_categories: Optional[List[str]] = None
    fixed_commitments: Optional[List[FixedCommitmentInput]] = None


class UserPreferenceResponse(BaseModel):
    theme: str
    default_focus_minutes: int
    default_break_minutes: int
    buffer_minutes_between_tasks: int
    auto_daily_briefing: bool
    auto_weekly_report: bool
    auto_deadline_reminders: bool
    auto_routine_analysis: bool
    require_approval_for_schedule_changes: bool
    ai_personalization_enabled: bool
    notification_channels: Dict[str, Any]

    model_config = {"from_attributes": True}


class UserPreferenceUpdate(BaseModel):
    theme: Optional[str] = Field(default=None, pattern="^(dark|light)$")
    default_focus_minutes: Optional[int] = Field(default=None, ge=5, le=180)
    default_break_minutes: Optional[int] = Field(default=None, ge=1, le=60)
    buffer_minutes_between_tasks: Optional[int] = Field(default=None, ge=0, le=60)
    auto_daily_briefing: Optional[bool] = None
    auto_weekly_report: Optional[bool] = None
    auto_deadline_reminders: Optional[bool] = None
    auto_routine_analysis: Optional[bool] = None
    require_approval_for_schedule_changes: Optional[bool] = None
    ai_personalization_enabled: Optional[bool] = None


class MeResponse(BaseModel):
    id: uuid.UUID
    email: EmailStr
    auth_provider: str
    is_verified: bool
    created_at: datetime
    profile: UserProfileResponse
    preferences: UserPreferenceResponse
    plan_tier: str = "free_beta"
