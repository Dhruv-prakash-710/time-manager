from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import List, Optional

from pydantic import BaseModel, Field, model_validator


class PlanItemCreate(BaseModel):
    task_id: Optional[uuid.UUID] = None
    category_id: Optional[uuid.UUID] = None
    title: str = Field(min_length=1, max_length=200)
    item_type: str = Field(default="task", pattern="^(task|fixed_commitment|break|buffer)$")
    start_time: datetime
    end_time: datetime
    is_locked: bool = False
    rationale: Optional[str] = None

    @model_validator(mode="after")
    def validate_times(self) -> "PlanItemCreate":
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        return self


class PlanItemUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    start_time: Optional[datetime] = None
    end_time: Optional[datetime] = None
    status: Optional[str] = Field(default=None, pattern="^(planned|completed|missed|rescheduled)$")
    is_locked: Optional[bool] = None


class PlanItemResponse(BaseModel):
    id: uuid.UUID
    daily_plan_id: uuid.UUID
    task_id: Optional[uuid.UUID] = None
    category_id: Optional[uuid.UUID] = None
    title: str
    item_type: str
    start_time: datetime
    end_time: datetime
    is_locked: bool
    status: str
    rationale: Optional[str] = None

    model_config = {"from_attributes": True}


class ScheduleConflict(BaseModel):
    item_a: str
    item_b: str
    overlap_minutes: int


class DailyPlanResponse(BaseModel):
    id: uuid.UUID
    plan_date: date
    total_planned_minutes: int
    feasibility_score: float
    status: str
    notes: Optional[str] = None
    conflicts: List[ScheduleConflict] = Field(default_factory=list)
    items: List[PlanItemResponse] = Field(default_factory=list)


class GenerateScheduleRequest(BaseModel):
    plan_date: date
    include_breaks: bool = True
    respect_preferences: bool = True
    task_ids: Optional[List[uuid.UUID]] = None


class AdaptiveRescheduleRequest(BaseModel):
    plan_date: date
    missed_item_id: Optional[uuid.UUID] = None
    reason: str = Field(default="Missed or delayed scheduled block", max_length=400)


class EnergySuggestRequest(BaseModel):
    energy_level: str = Field(pattern="^(low|medium|high)$")
    plan_date: Optional[date] = None
    available_minutes: Optional[int] = Field(default=None, ge=15, le=720)


class PlanRecoveryPreviewRequest(BaseModel):
    plan_date: Optional[date] = None


class PlanRecoveryMoveInput(BaseModel):
    plan_item_id: uuid.UUID
    target_date: date
    proposed_start: datetime
    proposed_end: datetime
    why: Optional[str] = None


class PlanRecoveryApplyRequest(BaseModel):
    recommendation_id: Optional[uuid.UUID] = None
    moves: List[PlanRecoveryMoveInput] = Field(min_length=1, max_length=50)
