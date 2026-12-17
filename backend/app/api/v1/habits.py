from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.life import Category, Habit, HabitCompletion
from app.models.user import User

router = APIRouter(prefix="/habits", tags=["Habits"])


class HabitCreate(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    description: Optional[str] = Field(default=None, max_length=1000)
    category_id: Optional[uuid.UUID] = None
    frequency: str = Field(default="daily", pattern="^(daily|weekly)$")
    target_days_per_week: int = Field(default=7, ge=1, le=7)
    color: str = Field(default="#6366F1", max_length=16)


class HabitUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=160)
    description: Optional[str] = Field(default=None, max_length=1000)
    category_id: Optional[uuid.UUID] = None
    frequency: Optional[str] = Field(default=None, pattern="^(daily|weekly)$")
    target_days_per_week: Optional[int] = Field(default=None, ge=1, le=7)
    color: Optional[str] = Field(default=None, max_length=16)
    is_active: Optional[bool] = None


def _compute_habit_stats(habit: Habit, today: date) -> dict:
    dates = {c.completed_date for c in habit.completions}
    completed_today = today in dates

    # Current streak ending today or yesterday
    current_streak = 0
    cursor = today if completed_today else (today - timedelta(days=1))
    while cursor in dates:
        current_streak += 1
        cursor -= timedelta(days=1)

    # Best streak
    best_streak = 0
    if dates:
        sorted_dates = sorted(dates)
        run = 1
        best_streak = 1
        for i in range(1, len(sorted_dates)):
            if sorted_dates[i] == sorted_dates[i - 1] + timedelta(days=1):
                run += 1
                best_streak = max(best_streak, run)
            else:
                run = 1

    # Last 7 days (oldest -> today)
    last_7_days = [
        {"date": (today - timedelta(days=offset)).isoformat(), "completed": (today - timedelta(days=offset)) in dates}
        for offset in range(6, -1, -1)
    ]
    completed_last_7 = sum(1 for d in last_7_days if d["completed"])
    weekly_consistency_pct = round(min(100.0, (completed_last_7 / max(1, habit.target_days_per_week)) * 100.0), 1)

    return {
        "id": str(habit.id),
        "title": habit.title,
        "description": habit.description,
        "category_id": str(habit.category_id) if habit.category_id else None,
        "frequency": habit.frequency,
        "target_days_per_week": habit.target_days_per_week,
        "color": habit.color,
        "is_active": habit.is_active,
        "completed_today": completed_today,
        "current_streak": current_streak,
        "best_streak": best_streak,
        "weekly_completions": last_7_days,
        "completed_last_7_days": completed_last_7,
        "weekly_consistency_pct": weekly_consistency_pct,
        "total_completions": len(dates),
        "created_at": habit.created_at.isoformat(),
    }


@router.get("")
def list_habits(
    target_date: Optional[date] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    today = target_date or datetime.now(timezone.utc).date()
    habits = (
        db.scalars(
            select(Habit)
            .options(joinedload(Habit.completions))
            .where(Habit.user_id == current_user.id, Habit.is_active.is_(True))
            .order_by(Habit.created_at.asc())
        )
        .unique()
        .all()
    )
    items = [_compute_habit_stats(h, today) for h in habits]
    completed_today_count = sum(1 for i in items if i["completed_today"])
    avg_consistency = round(sum(i["weekly_consistency_pct"] for i in items) / len(items), 1) if items else 0.0
    return {
        "habits": items,
        "summary": {
            "total_habits": len(items),
            "completed_today": completed_today_count,
            "weekly_consistency_pct": avg_consistency,
        },
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_habit(
    payload: HabitCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.category_id:
        cat = db.scalar(select(Category).where(Category.id == payload.category_id, Category.user_id == current_user.id))
        if not cat:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category not found")

    habit = Habit(
        user_id=current_user.id,
        title=payload.title.strip(),
        description=payload.description,
        category_id=payload.category_id,
        frequency=payload.frequency,
        target_days_per_week=payload.target_days_per_week,
        color=payload.color,
    )
    db.add(habit)
    db.commit()
    db.refresh(habit)
    return _compute_habit_stats(habit, datetime.now(timezone.utc).date())


@router.patch("/{habit_id}")
def update_habit(
    habit_id: uuid.UUID,
    payload: HabitUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    habit = db.scalar(
        select(Habit).options(joinedload(Habit.completions)).where(Habit.id == habit_id, Habit.user_id == current_user.id)
    )
    if not habit:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Habit not found")

    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(habit, k, v)
    db.commit()
    db.refresh(habit)
    return _compute_habit_stats(habit, datetime.now(timezone.utc).date())


@router.post("/{habit_id}/toggle")
def toggle_habit_completion(
    habit_id: uuid.UUID,
    target_date: Optional[date] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    habit = db.scalar(
        select(Habit).options(joinedload(Habit.completions)).where(Habit.id == habit_id, Habit.user_id == current_user.id)
    )
    if not habit:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Habit not found")

    d = target_date or datetime.now(timezone.utc).date()
    existing = db.scalar(
        select(HabitCompletion).where(
            HabitCompletion.habit_id == habit.id,
            HabitCompletion.user_id == current_user.id,
            HabitCompletion.completed_date == d,
        )
    )
    if existing:
        db.delete(existing)
    else:
        db.add(HabitCompletion(user_id=current_user.id, habit_id=habit.id, completed_date=d))
    db.commit()
    db.refresh(habit)
    return _compute_habit_stats(habit, datetime.now(timezone.utc).date())


@router.delete("/{habit_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_habit(
    habit_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    habit = db.scalar(select(Habit).where(Habit.id == habit_id, Habit.user_id == current_user.id))
    if not habit:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Habit not found")
    db.delete(habit)
    db.commit()
