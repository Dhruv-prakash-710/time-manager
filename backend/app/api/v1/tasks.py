from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.life import Category, Goal, Task, TaskDependency
from app.models.user import User
from app.schemas.common import PaginatedResponse
from app.schemas.life import TaskCreate, TaskResponse, TaskUpdate

router = APIRouter(prefix="/tasks", tags=["Tasks"])


def _clean_tags(tags: list[str]) -> list[str]:
    seen = set()
    cleaned = []
    for t in tags:
        val = t.strip().lower()
        if val and val not in seen:
            seen.add(val)
            cleaned.append(val[:32])
    return cleaned


def _task_to_response(task: Task, dep_ids: list[uuid.UUID]) -> TaskResponse:
    meta = task.metadata_json or {}
    return TaskResponse(
        id=task.id,
        title=task.title,
        description=task.description,
        category_id=task.category_id,
        goal_id=task.goal_id,
        priority=task.priority,
        status=task.status,
        estimated_minutes=task.estimated_minutes,
        actual_minutes=task.actual_minutes,
        deadline=task.deadline,
        is_flexible=task.is_flexible,
        is_recurring=task.is_recurring,
        recurrence_rule=task.recurrence_rule,
        preferred_time_window=task.preferred_time_window,
        postponement_count=task.postponement_count,
        completed_at=task.completed_at,
        tags=list(meta.get("tags", [])),
        depends_on_task_ids=dep_ids,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


def _sync_dependencies(db: Session, user_id: uuid.UUID, task_id: uuid.UUID, dep_ids: list[uuid.UUID]) -> list[uuid.UUID]:
    existing = db.scalars(select(TaskDependency).where(TaskDependency.task_id == task_id)).all()
    for row in existing:
        db.delete(row)
    db.flush()

    clean_ids: list[uuid.UUID] = []
    for dep_id in dict.fromkeys(dep_ids):
        if dep_id == task_id:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="A task cannot depend on itself")
        dep_task = db.scalar(select(Task).where(Task.id == dep_id, Task.user_id == user_id))
        if not dep_task:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Dependency task {dep_id} not found")
        db.add(TaskDependency(user_id=user_id, task_id=task_id, depends_on_task_id=dep_id))
        clean_ids.append(dep_id)
    return clean_ids


@router.get("", response_model=PaginatedResponse[TaskResponse])
def list_tasks(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    goal_id: Optional[uuid.UUID] = Query(default=None),
    category_id: Optional[uuid.UUID] = Query(default=None),
    priority: Optional[int] = Query(default=None, ge=1, le=5),
    search: Optional[str] = Query(default=None),
    sort_by: str = Query(default="priority", pattern="^(priority|due_date|duration|created_at|title)$"),
    limit: int = Query(default=100, ge=1, le=300),
    offset: int = Query(default=0, ge=0),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Task).where(Task.user_id == current_user.id)
    count_stmt = select(func.count(Task.id)).where(Task.user_id == current_user.id)

    if status_filter:
        stmt = stmt.where(Task.status == status_filter)
        count_stmt = count_stmt.where(Task.status == status_filter)
    if goal_id:
        stmt = stmt.where(Task.goal_id == goal_id)
        count_stmt = count_stmt.where(Task.goal_id == goal_id)
    if category_id:
        stmt = stmt.where(Task.category_id == category_id)
        count_stmt = count_stmt.where(Task.category_id == category_id)
    if priority:
        stmt = stmt.where(Task.priority == priority)
        count_stmt = count_stmt.where(Task.priority == priority)
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        cond = or_(Task.title.ilike(pattern), Task.description.ilike(pattern))
        stmt = stmt.where(cond)
        count_stmt = count_stmt.where(cond)

    order_clauses = {
        "priority": (Task.priority.asc(), Task.deadline.asc().nullslast(), Task.created_at.desc()),
        "due_date": (Task.deadline.asc().nullslast(), Task.priority.asc()),
        "duration": (Task.estimated_minutes.desc(), Task.priority.asc()),
        "created_at": (Task.created_at.desc(),),
        "title": (Task.title.asc(),),
    }[sort_by]

    total = db.scalar(count_stmt) or 0
    rows = db.scalars(stmt.order_by(*order_clauses).limit(limit).offset(offset)).all()

    task_ids = [t.id for t in rows]
    deps_map: dict[uuid.UUID, list[uuid.UUID]] = {tid: [] for tid in task_ids}
    if task_ids:
        deps = db.scalars(select(TaskDependency).where(TaskDependency.task_id.in_(task_ids))).all()
        for d in deps:
            deps_map[d.task_id].append(d.depends_on_task_id)

    return PaginatedResponse(
        items=[_task_to_response(t, deps_map.get(t.id, [])) for t in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.post("", response_model=TaskResponse, status_code=status.HTTP_201_CREATED)
def create_task(
    payload: TaskCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.category_id:
        if not db.scalar(select(Category.id).where(Category.id == payload.category_id, Category.user_id == current_user.id)):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category not found")
    if payload.goal_id:
        if not db.scalar(select(Goal.id).where(Goal.id == payload.goal_id, Goal.user_id == current_user.id)):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Goal not found")

    clean_title = payload.title.strip()
    if not clean_title:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Task title cannot be empty")

    task = Task(
        user_id=current_user.id,
        title=clean_title,
        description=payload.description.strip() if payload.description else None,
        category_id=payload.category_id,
        goal_id=payload.goal_id,
        priority=payload.priority,
        status=payload.status,
        completed_at=datetime.now(timezone.utc) if payload.status == "completed" else None,
        estimated_minutes=payload.estimated_minutes,
        deadline=payload.deadline,
        is_flexible=payload.is_flexible,
        is_recurring=payload.is_recurring,
        recurrence_rule=payload.recurrence_rule,
        preferred_time_window=payload.preferred_time_window,
        metadata_json={"tags": _clean_tags(payload.tags)},
    )
    db.add(task)
    db.flush()

    dep_ids = _sync_dependencies(db, current_user.id, task.id, payload.depends_on_task_ids)
    db.commit()
    db.refresh(task)
    return _task_to_response(task, dep_ids)


@router.patch("/{task_id}", response_model=TaskResponse)
def update_task(
    task_id: uuid.UUID,
    payload: TaskUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = db.scalar(select(Task).where(Task.id == task_id, Task.user_id == current_user.id))
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")

    data = payload.model_dump(exclude_unset=True)
    dep_ids_input = data.pop("depends_on_task_ids", None)
    tags_input = data.pop("tags", None)

    if "title" in data and data["title"] is not None:
        data["title"] = data["title"].strip()
        if not data["title"]:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Task title cannot be empty")

    if data.get("status") == "deferred" and task.status != "deferred":
        task.postponement_count += 1
    if data.get("status") == "completed" and task.status != "completed":
        task.completed_at = datetime.now(timezone.utc)
    elif "status" in data and data["status"] != "completed" and task.status == "completed":
        task.completed_at = None

    for k, v in data.items():
        setattr(task, k, v)

    if tags_input is not None:
        meta = dict(task.metadata_json or {})
        meta["tags"] = _clean_tags(tags_input)
        task.metadata_json = meta

    if dep_ids_input is not None:
        dep_ids = _sync_dependencies(db, current_user.id, task.id, dep_ids_input)
    else:
        dep_ids = [
            d.depends_on_task_id
            for d in db.scalars(select(TaskDependency).where(TaskDependency.task_id == task.id)).all()
        ]

    db.commit()
    db.refresh(task)
    return _task_to_response(task, dep_ids)


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(
    task_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = db.scalar(select(Task).where(Task.id == task_id, Task.user_id == current_user.id))
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    db.delete(task)
    db.commit()
