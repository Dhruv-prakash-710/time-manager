from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field, model_validator


class CategoryCreate(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    color: str = Field(default="#6366F1", max_length=16)
    icon: str = Field(default="clock", max_length=40)
    kind: str = Field(default="general", max_length=32)


class CategoryResponse(BaseModel):
    id: uuid.UUID
    name: str
    color: str
    icon: str
    kind: str
    is_default: bool

    model_config = {"from_attributes": True}


class ActivityCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    category_id: Optional[uuid.UUID] = None
    task_id: Optional[uuid.UUID] = None
    start_time: datetime
    end_time: datetime
    notes: Optional[str] = Field(default=None, max_length=2000)
    mood_score: Optional[int] = Field(default=None, ge=1, le=5)
    energy_score: Optional[int] = Field(default=None, ge=1, le=5)
    completion_status: str = Field(default="completed", pattern="^(completed|partial|interrupted)$")
    interruption_count: int = Field(default=0, ge=0, le=100)
    tags: List[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_times(self) -> "ActivityCreate":
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        return self


class ActivityUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    category_id: Optional[uuid.UUID] = None
    task_id: Optional[uuid.UUID] = None
    start_time: Optional[datetime] = None
    end_time: Optional[datetime] = None
    notes: Optional[str] = Field(default=None, max_length=2000)
    mood_score: Optional[int] = Field(default=None, ge=1, le=5)
    energy_score: Optional[int] = Field(default=None, ge=1, le=5)
    completion_status: Optional[str] = Field(default=None, pattern="^(completed|partial|interrupted)$")
    interruption_count: Optional[int] = Field(default=None, ge=0, le=100)
    tags: Optional[List[str]] = None


class ActivityResponse(BaseModel):
    id: uuid.UUID
    title: str
    category_id: Optional[uuid.UUID] = None
    category_name: Optional[str] = None
    category_color: Optional[str] = None
    task_id: Optional[uuid.UUID] = None
    start_time: datetime
    end_time: datetime
    duration_minutes: int
    notes: Optional[str] = None
    mood_score: Optional[int] = None
    energy_score: Optional[int] = None
    completion_status: str
    source: str
    interruption_count: int
    tags: List[str] = Field(default_factory=list)
    created_at: datetime


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: Optional[str] = Field(default=None, max_length=3000)
    category_id: Optional[uuid.UUID] = None
    goal_id: Optional[uuid.UUID] = None
    priority: int = Field(default=3, ge=1, le=5)
    status: str = Field(default="todo", pattern="^(todo|scheduled|in_progress|completed|deferred|cancelled)$")
    estimated_minutes: int = Field(default=45, ge=5, le=720)
    deadline: Optional[datetime] = None
    is_flexible: bool = True
    is_recurring: bool = False
    recurrence_rule: Optional[str] = Field(default=None, max_length=120)
    preferred_time_window: Optional[str] = Field(default=None, pattern="^(morning|afternoon|evening)$")
    tags: List[str] = Field(default_factory=list)
    depends_on_task_ids: List[uuid.UUID] = Field(default_factory=list)


class TaskUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    description: Optional[str] = Field(default=None, max_length=3000)
    category_id: Optional[uuid.UUID] = None
    goal_id: Optional[uuid.UUID] = None
    priority: Optional[int] = Field(default=None, ge=1, le=5)
    status: Optional[str] = Field(default=None, pattern="^(todo|scheduled|in_progress|completed|deferred|cancelled)$")
    estimated_minutes: Optional[int] = Field(default=None, ge=5, le=720)
    deadline: Optional[datetime] = None
    is_flexible: Optional[bool] = None
    preferred_time_window: Optional[str] = Field(default=None, pattern="^(morning|afternoon|evening)$")
    tags: Optional[List[str]] = None
    depends_on_task_ids: Optional[List[uuid.UUID]] = None


class TaskResponse(BaseModel):
    id: uuid.UUID
    title: str
    description: Optional[str] = None
    category_id: Optional[uuid.UUID] = None
    goal_id: Optional[uuid.UUID] = None
    priority: int
    status: str
    estimated_minutes: int
    actual_minutes: int
    deadline: Optional[datetime] = None
    is_flexible: bool
    is_recurring: bool
    recurrence_rule: Optional[str] = None
    preferred_time_window: Optional[str] = None
    postponement_count: int
    completed_at: Optional[datetime] = None
    tags: List[str] = Field(default_factory=list)
    depends_on_task_ids: List[uuid.UUID] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class MilestoneCreate(BaseModel):
    title: str = Field(min_length=1, max_length=180)
    due_date: Optional[date] = None
    sort_order: int = 0


class MilestoneResponse(BaseModel):
    id: uuid.UUID
    goal_id: uuid.UUID
    title: str
    due_date: Optional[date] = None
    is_completed: bool
    completed_at: Optional[datetime] = None
    sort_order: int

    model_config = {"from_attributes": True}


class GoalCreate(BaseModel):
    title: str = Field(min_length=1, max_length=180)
    description: Optional[str] = Field(default=None, max_length=3000)
    category_id: Optional[uuid.UUID] = None
    target_date: Optional[date] = None
    priority: int = Field(default=3, ge=1, le=5)
    target_hours_per_week: float = Field(default=5.0, ge=0.5, le=80.0)
    milestones: List[MilestoneCreate] = Field(default_factory=list)


class GoalUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=180)
    description: Optional[str] = Field(default=None, max_length=3000)
    category_id: Optional[uuid.UUID] = None
    target_date: Optional[date] = None
    priority: Optional[int] = Field(default=None, ge=1, le=5)
    status: Optional[str] = Field(default=None, pattern="^(active|paused|completed|archived)$")
    target_hours_per_week: Optional[float] = Field(default=None, ge=0.5, le=80.0)


class GoalResponse(BaseModel):
    id: uuid.UUID
    title: str
    description: Optional[str] = None
    category_id: Optional[uuid.UUID] = None
    target_date: Optional[date] = None
    priority: int
    status: str
    target_hours_per_week: float
    progress_pct: float
    invested_minutes_this_week: int = 0
    total_invested_minutes: int = 0
    linked_task_count: int = 0
    completed_task_count: int = 0
    milestones: List[MilestoneResponse] = Field(default_factory=list)
    created_at: datetime


class DashboardSummaryResponse(BaseModel):
    date: date
    greeting_name: str
    planned_minutes_today: int
    logged_minutes_today: int
    logged_minutes_week: int = 0
    focus_minutes_today: int = 0
    completed_tasks_count: int
    completed_tasks_today: int = 0
    pending_tasks_count: int
    upcoming_deadlines: List[TaskResponse]
    active_focus_session: Optional[Dict[str, Any]] = None
    today_plan_items: List[Dict[str, Any]] = Field(default_factory=list)
    recent_activities: List[ActivityResponse] = Field(default_factory=list)
    time_distribution_week: List[Dict[str, Any]] = Field(default_factory=list)
    weekly_goal_progress: List[Dict[str, Any]] = Field(default_factory=list)
    habit_summary: Dict[str, Any] = Field(default_factory=dict)
    weekly_productivity_series: List[Dict[str, Any]] = Field(default_factory=list)
    daily_progress_pct: float = 0.0
    daily_progress_basis: str = "no_items"
    ai_insights: List[Dict[str, Any]] = Field(default_factory=list)
    ai_status: Dict[str, Any] = Field(default_factory=dict)
    recommended_next_action: Optional[Dict[str, Any]] = None
    momentum: Dict[str, Any] = Field(default_factory=dict)
