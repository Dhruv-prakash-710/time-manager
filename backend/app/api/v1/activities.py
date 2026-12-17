from __future__ import annotations

import uuid
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from app.core.database import ensure_utc, get_db
from app.core.security import get_current_user
from app.models.life import Activity, ActivityTag, Category, Task
from app.models.user import User
from app.schemas.common import PaginatedResponse
from app.schemas.life import ActivityCreate, ActivityResponse, ActivityUpdate

router = APIRouter(prefix="/activities", tags=["Activities"])


def _to_activity_response(act: Activity, category: Optional[Category]) -> ActivityResponse:
    return ActivityResponse(
        id=act.id,
        title=act.title,
        category_id=act.category_id,
        category_name=category.name if category else None,
        category_color=category.color if category else None,
        task_id=act.task_id,
        start_time=act.start_time,
        end_time=act.end_time,
        duration_minutes=act.duration_minutes,
        notes=act.notes,
        mood_score=act.mood_score,
        energy_score=act.energy_score,
        completion_status=act.completion_status,
        source=act.source,
        interruption_count=act.interruption_count,
        tags=[t.tag for t in act.tags],
        created_at=act.created_at,
    )


@router.get("", response_model=PaginatedResponse[ActivityResponse])
def list_activities(
    start_date: Optional[datetime] = Query(default=None),
    end_date: Optional[datetime] = Query(default=None),
    category_id: Optional[uuid.UUID] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = (
        select(Activity)
        .options(joinedload(Activity.tags))
        .where(Activity.user_id == current_user.id)
    )
    count_stmt = select(func.count(Activity.id)).where(Activity.user_id == current_user.id)

    if start_date:
        stmt = stmt.where(Activity.start_time >= start_date)
        count_stmt = count_stmt.where(Activity.start_time >= start_date)
    if end_date:
        stmt = stmt.where(Activity.end_time <= end_date)
        count_stmt = count_stmt.where(Activity.end_time <= end_date)
    if category_id:
        stmt = stmt.where(Activity.category_id == category_id)
        count_stmt = count_stmt.where(Activity.category_id == category_id)

    total = db.scalar(count_stmt) or 0
    rows = db.scalars(stmt.order_by(Activity.start_time.desc()).limit(limit).offset(offset)).unique().all()

    categories = {
        c.id: c for c in db.scalars(select(Category).where(Category.user_id == current_user.id)).all()
    }
    items = [_to_activity_response(a, categories.get(a.category_id) if a.category_id else None) for a in rows]
    return PaginatedResponse(items=items, total=total, limit=limit, offset=offset)


@router.post("", response_model=ActivityResponse, status_code=status.HTTP_201_CREATED)
def create_activity(
    payload: ActivityCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.category_id:
        cat = db.scalar(select(Category).where(Category.id == payload.category_id, Category.user_id == current_user.id))
        if not cat:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category not found")
    else:
        cat = None

    task = None
    if payload.task_id:
        task = db.scalar(select(Task).where(Task.id == payload.task_id, Task.user_id == current_user.id))
        if not task:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Linked task not found")

    duration_minutes = max(1, int((payload.end_time - payload.start_time).total_seconds() // 60))
    act = Activity(
        user_id=current_user.id,
        title=payload.title.strip(),
        category_id=payload.category_id,
        task_id=payload.task_id,
        start_time=payload.start_time,
        end_time=payload.end_time,
        duration_minutes=duration_minutes,
        notes=payload.notes,
        mood_score=payload.mood_score,
        energy_score=payload.energy_score,
        completion_status=payload.completion_status,
        source="manual",
        interruption_count=payload.interruption_count,
    )
    db.add(act)
    db.flush()

    seen_tags = set()
    for raw_tag in payload.tags:
        clean = raw_tag.strip().lower()
        if clean and clean not in seen_tags:
            seen_tags.add(clean)
            db.add(ActivityTag(user_id=current_user.id, activity_id=act.id, tag=clean))

    if task:
        task.actual_minutes += duration_minutes
        if payload.completion_status == "completed" and task.status != "completed":
            task.status = "completed"
            task.completed_at = payload.end_time

    db.commit()
    db.refresh(act)
    return _to_activity_response(act, cat)


@router.patch("/{activity_id}", response_model=ActivityResponse)
def update_activity(
    activity_id: uuid.UUID,
    payload: ActivityUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    act = db.scalar(
        select(Activity)
        .options(joinedload(Activity.tags))
        .where(Activity.id == activity_id, Activity.user_id == current_user.id)
    )
    if not act:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activity not found")

    data = payload.model_dump(exclude_unset=True)
    tags = data.pop("tags", None)
    for k, v in data.items():
        setattr(act, k, v)

    if ensure_utc(act.end_time) <= ensure_utc(act.start_time):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="end_time must be after start_time")
    act.duration_minutes = max(1, int((ensure_utc(act.end_time) - ensure_utc(act.start_time)).total_seconds() // 60))

    if tags is not None:
        for existing_tag in list(act.tags):
            db.delete(existing_tag)
        db.flush()
        for raw_tag in set(t.strip().lower() for t in tags if t.strip()):
            db.add(ActivityTag(user_id=current_user.id, activity_id=act.id, tag=raw_tag))

    db.commit()
    db.refresh(act)
    cat = db.get(Category, act.category_id) if act.category_id else None
    return _to_activity_response(act, cat)


@router.delete("/{activity_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_activity(
    activity_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    act = db.scalar(select(Activity).where(Activity.id == activity_id, Activity.user_id == current_user.id))
    if not act:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Activity not found")
    db.delete(act)
    db.commit()
