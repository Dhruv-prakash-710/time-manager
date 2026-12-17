from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.life import Activity, Category, Goal, GoalMilestone, Task
from app.models.user import User
from app.schemas.life import GoalCreate, GoalResponse, GoalUpdate, MilestoneCreate, MilestoneResponse

router = APIRouter(prefix="/goals", tags=["Goals & Projects"])


def _recompute_goal_metrics(db: Session, user_id: uuid.UUID, goal: Goal) -> GoalResponse:
    tasks = db.scalars(select(Task).where(Task.user_id == user_id, Task.goal_id == goal.id)).all()
    task_ids = [t.id for t in tasks]
    completed_tasks = sum(1 for t in tasks if t.status == "completed")

    milestones = goal.milestones or []
    completed_milestones = sum(1 for m in milestones if m.is_completed)

    # Progress blends completed milestones & linked tasks deterministically
    total_units = len(milestones) + len(tasks)
    if total_units > 0:
        goal.progress_pct = round(((completed_milestones + completed_tasks) / total_units) * 100.0, 1)
    elif goal.status == "completed":
        goal.progress_pct = 100.0

    week_ago = datetime.now(timezone.utc) - timedelta(days=7)
    total_mins = 0
    week_mins = 0
    if task_ids:
        acts = db.scalars(
            select(Activity).where(Activity.user_id == user_id, Activity.task_id.in_(task_ids))
        ).all()
        for a in acts:
            total_mins += a.duration_minutes
            start = a.start_time if a.start_time.tzinfo else a.start_time.replace(tzinfo=timezone.utc)
            if start >= week_ago:
                week_mins += a.duration_minutes

    return GoalResponse(
        id=goal.id,
        title=goal.title,
        description=goal.description,
        category_id=goal.category_id,
        target_date=goal.target_date,
        priority=goal.priority,
        status=goal.status,
        target_hours_per_week=goal.target_hours_per_week,
        progress_pct=goal.progress_pct,
        invested_minutes_this_week=week_mins,
        total_invested_minutes=total_mins,
        linked_task_count=len(tasks),
        completed_task_count=completed_tasks,
        milestones=[MilestoneResponse.model_validate(m) for m in milestones],
        created_at=goal.created_at,
    )


@router.get("", response_model=List[GoalResponse])
def list_goals(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    goals = (
        db.scalars(
            select(Goal)
            .options(joinedload(Goal.milestones))
            .where(Goal.user_id == current_user.id)
            .order_by(Goal.priority.asc(), Goal.created_at.desc())
        )
        .unique()
        .all()
    )
    results = [_recompute_goal_metrics(db, current_user.id, g) for g in goals]
    db.commit()
    return results


@router.post("", response_model=GoalResponse, status_code=status.HTTP_201_CREATED)
def create_goal(
    payload: GoalCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.category_id:
        if not db.scalar(select(Category.id).where(Category.id == payload.category_id, Category.user_id == current_user.id)):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category not found")

    goal = Goal(
        user_id=current_user.id,
        title=payload.title.strip(),
        description=payload.description,
        category_id=payload.category_id,
        target_date=payload.target_date,
        priority=payload.priority,
        target_hours_per_week=payload.target_hours_per_week,
    )
    db.add(goal)
    db.flush()

    for idx, m in enumerate(payload.milestones):
        db.add(
            GoalMilestone(
                user_id=current_user.id,
                goal_id=goal.id,
                title=m.title.strip(),
                due_date=m.due_date,
                sort_order=m.sort_order or idx,
            )
        )

    db.commit()
    db.refresh(goal)
    return _recompute_goal_metrics(db, current_user.id, goal)


@router.patch("/{goal_id}", response_model=GoalResponse)
def update_goal(
    goal_id: uuid.UUID,
    payload: GoalUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    goal = db.scalar(
        select(Goal).options(joinedload(Goal.milestones)).where(Goal.id == goal_id, Goal.user_id == current_user.id)
    )
    if not goal:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Goal not found")

    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(goal, k, v)
    res = _recompute_goal_metrics(db, current_user.id, goal)
    db.commit()
    return res


@router.post("/{goal_id}/milestones", response_model=MilestoneResponse, status_code=status.HTTP_201_CREATED)
def add_milestone(
    goal_id: uuid.UUID,
    payload: MilestoneCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    goal = db.scalar(select(Goal).where(Goal.id == goal_id, Goal.user_id == current_user.id))
    if not goal:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Goal not found")

    ms = GoalMilestone(
        user_id=current_user.id,
        goal_id=goal.id,
        title=payload.title.strip(),
        due_date=payload.due_date,
        sort_order=payload.sort_order,
    )
    db.add(ms)
    db.commit()
    db.refresh(ms)
    return MilestoneResponse.model_validate(ms)


@router.post("/{goal_id}/milestones/{milestone_id}/toggle", response_model=MilestoneResponse)
def toggle_milestone(
    goal_id: uuid.UUID,
    milestone_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ms = db.scalar(
        select(GoalMilestone).where(
            GoalMilestone.id == milestone_id,
            GoalMilestone.goal_id == goal_id,
            GoalMilestone.user_id == current_user.id,
        )
    )
    if not ms:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Milestone not found")

    ms.is_completed = not ms.is_completed
    ms.completed_at = datetime.now(timezone.utc) if ms.is_completed else None
    db.commit()
    db.refresh(ms)
    return MilestoneResponse.model_validate(ms)


@router.delete("/{goal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_goal(
    goal_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    goal = db.scalar(select(Goal).where(Goal.id == goal_id, Goal.user_id == current_user.id))
    if not goal:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Goal not found")
    db.delete(goal)
    db.commit()
