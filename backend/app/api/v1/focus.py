from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import ensure_utc, get_db
from app.core.security import get_current_user
from app.models.life import Activity, Category, DistractionItem, FocusSession, Task
from app.models.user import User

router = APIRouter(prefix="/focus", tags=["Focus Intelligence"])


class StartFocusRequest(BaseModel):
    title: str = Field(min_length=1, max_length=180)
    task_id: Optional[uuid.UUID] = None
    category_id: Optional[uuid.UUID] = None
    planned_minutes: int = Field(default=45, ge=5, le=180)


class InterruptionRequest(BaseModel):
    note: str = Field(default="Manual interruption logged", max_length=300)


class CompleteFocusRequest(BaseModel):
    actual_minutes: Optional[int] = Field(default=None, ge=1, le=360)
    break_minutes: int = Field(default=0, ge=0, le=120)
    log_as_activity: bool = True
    mood_score: Optional[int] = Field(default=None, ge=1, le=5)
    energy_score: Optional[int] = Field(default=None, ge=1, le=5)


class DistractionCreateRequest(BaseModel):
    content: str = Field(min_length=1, max_length=400)
    focus_session_id: Optional[uuid.UUID] = None


class DistractionConvertRequest(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    priority: int = Field(default=3, ge=1, le=5)
    estimated_minutes: int = Field(default=30, ge=5, le=480)
    category_id: Optional[uuid.UUID] = None


def _serialize_session(f: FocusSession) -> dict:
    return {
        "id": str(f.id),
        "title": f.title,
        "task_id": str(f.task_id) if f.task_id else None,
        "category_id": str(f.category_id) if f.category_id else None,
        "planned_minutes": f.planned_minutes,
        "actual_minutes": f.actual_minutes,
        "break_minutes": f.break_minutes,
        "interruption_count": f.interruption_count,
        "interruption_notes": f.interruption_notes,
        "status": f.status,
        "started_at": ensure_utc(f.started_at).isoformat(),
        "ended_at": ensure_utc(f.ended_at).isoformat() if f.ended_at else None,
    }


@router.get("/sessions")
def list_focus_sessions(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(FocusSession)
        .where(FocusSession.user_id == current_user.id)
        .order_by(FocusSession.started_at.desc())
        .limit(50)
    ).all()
    completed = [r for r in rows if r.status == "completed"]
    return {
        "sessions": [_serialize_session(r) for r in rows],
        "stats": {
            "total_sessions": len(rows),
            "completed_sessions": len(completed),
            "total_focus_minutes": sum(r.actual_minutes for r in completed),
            "total_interruptions": sum(r.interruption_count for r in rows),
        },
    }


@router.post("/sessions", status_code=status.HTTP_201_CREATED)
def start_focus_session(
    payload: StartFocusRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.task_id:
        if not db.scalar(select(Task.id).where(Task.id == payload.task_id, Task.user_id == current_user.id)):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    if payload.category_id:
        if not db.scalar(select(Category.id).where(Category.id == payload.category_id, Category.user_id == current_user.id)):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category not found")

    session = FocusSession(
        user_id=current_user.id,
        task_id=payload.task_id,
        category_id=payload.category_id,
        title=payload.title.strip(),
        planned_minutes=payload.planned_minutes,
        status="active",
        started_at=datetime.now(timezone.utc),
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return _serialize_session(session)


@router.post("/sessions/{session_id}/interrupt")
def log_interruption(
    session_id: uuid.UUID,
    payload: InterruptionRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    s = db.scalar(
        select(FocusSession).where(FocusSession.id == session_id, FocusSession.user_id == current_user.id)
    )
    if not s:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Focus session not found")

    s.interruption_count += 1
    notes = list(s.interruption_notes or [])
    notes.append({"timestamp": datetime.now(timezone.utc).isoformat(), "note": payload.note})
    s.interruption_notes = notes
    db.commit()
    db.refresh(s)
    return _serialize_session(s)


def _serialize_distraction(d: DistractionItem) -> dict:
    return {
        "id": str(d.id),
        "content": d.content,
        "status": d.status,
        "focus_session_id": str(d.focus_session_id) if d.focus_session_id else None,
        "converted_task_id": str(d.converted_task_id) if d.converted_task_id else None,
        "created_at": ensure_utc(d.created_at).isoformat(),
    }


@router.get("/distractions")
def list_distractions(
    status_filter: str = "parked",
    focus_session_id: Optional[uuid.UUID] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(DistractionItem).where(DistractionItem.user_id == current_user.id)
    if status_filter != "all":
        stmt = stmt.where(DistractionItem.status == status_filter)
    if focus_session_id:
        stmt = stmt.where(DistractionItem.focus_session_id == focus_session_id)
    rows = db.scalars(stmt.order_by(DistractionItem.created_at.desc()).limit(50)).all()
    return {"items": [_serialize_distraction(r) for r in rows]}


@router.post("/distractions", status_code=status.HTTP_201_CREATED)
def create_distraction(
    payload: DistractionCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.focus_session_id:
        exists = db.scalar(
            select(FocusSession.id).where(
                FocusSession.id == payload.focus_session_id, FocusSession.user_id == current_user.id
            )
        )
        if not exists:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Focus session not found")

    item = DistractionItem(
        user_id=current_user.id,
        focus_session_id=payload.focus_session_id,
        content=payload.content.strip(),
        status="parked",
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return _serialize_distraction(item)


@router.post("/distractions/{distraction_id}/convert")
def convert_distraction_to_task(
    distraction_id: uuid.UUID,
    payload: DistractionConvertRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.scalar(
        select(DistractionItem).where(DistractionItem.id == distraction_id, DistractionItem.user_id == current_user.id)
    )
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Distraction item not found")
    if item.status == "converted" and item.converted_task_id:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Already converted to a task")

    if payload.category_id:
        if not db.scalar(select(Category.id).where(Category.id == payload.category_id, Category.user_id == current_user.id)):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category not found")

    task = Task(
        user_id=current_user.id,
        category_id=payload.category_id,
        title=(payload.title or item.content).strip()[:200],
        priority=payload.priority,
        status="todo",
        estimated_minutes=payload.estimated_minutes,
        metadata_json={"source": "distraction_parking_lot"},
    )
    db.add(task)
    db.flush()

    item.status = "converted"
    item.converted_task_id = task.id
    db.commit()
    db.refresh(item)
    return {"distraction": _serialize_distraction(item), "task_id": str(task.id), "task_title": task.title}


@router.post("/distractions/{distraction_id}/dismiss")
def dismiss_distraction(
    distraction_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.scalar(
        select(DistractionItem).where(DistractionItem.id == distraction_id, DistractionItem.user_id == current_user.id)
    )
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Distraction item not found")
    item.status = "dismissed"
    db.commit()
    db.refresh(item)
    return _serialize_distraction(item)


@router.post("/sessions/{session_id}/complete")
def complete_focus_session(
    session_id: uuid.UUID,
    payload: CompleteFocusRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    s = db.scalar(
        select(FocusSession).where(FocusSession.id == session_id, FocusSession.user_id == current_user.id)
    )
    if not s:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Focus session not found")

    now = datetime.now(timezone.utc)
    elapsed = max(1, int((now - ensure_utc(s.started_at)).total_seconds() // 60))
    actual = payload.actual_minutes if payload.actual_minutes is not None else elapsed

    s.actual_minutes = actual
    s.break_minutes = payload.break_minutes
    s.status = "completed"
    s.ended_at = now

    if payload.log_as_activity:
        db.add(
            Activity(
                user_id=current_user.id,
                category_id=s.category_id,
                task_id=s.task_id,
                title=s.title,
                start_time=ensure_utc(s.started_at),
                end_time=now,
                duration_minutes=actual,
                mood_score=payload.mood_score,
                energy_score=payload.energy_score,
                completion_status="completed" if s.interruption_count == 0 else "interrupted",
                source="focus_timer",
                interruption_count=s.interruption_count,
            )
        )
        if s.task_id:
            task = db.get(Task, s.task_id)
            if task and task.user_id == current_user.id:
                task.actual_minutes += actual

    db.commit()
    db.refresh(s)
    return _serialize_session(s)


def _serialize_distraction(d: DistractionItem) -> dict:
    return {
        "id": str(d.id),
        "content": d.content,
        "status": d.status,
        "focus_session_id": str(d.focus_session_id) if d.focus_session_id else None,
        "converted_task_id": str(d.converted_task_id) if d.converted_task_id else None,
        "created_at": ensure_utc(d.created_at).isoformat(),
    }


@router.get("/distractions")
def list_distractions(
    status_filter: str = "parked",
    focus_session_id: Optional[uuid.UUID] = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(DistractionItem).where(DistractionItem.user_id == current_user.id)
    if status_filter != "all":
        stmt = stmt.where(DistractionItem.status == status_filter)
    if focus_session_id:
        stmt = stmt.where(DistractionItem.focus_session_id == focus_session_id)
    rows = db.scalars(stmt.order_by(DistractionItem.created_at.desc()).limit(50)).all()
    return {"items": [_serialize_distraction(r) for r in rows]}


@router.post("/distractions", status_code=status.HTTP_201_CREATED)
def create_distraction(
    payload: DistractionCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.focus_session_id:
        exists = db.scalar(
            select(FocusSession.id).where(
                FocusSession.id == payload.focus_session_id, FocusSession.user_id == current_user.id
            )
        )
        if not exists:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Focus session not found")

    item = DistractionItem(
        user_id=current_user.id,
        focus_session_id=payload.focus_session_id,
        content=payload.content.strip(),
        status="parked",
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return _serialize_distraction(item)


@router.post("/distractions/{distraction_id}/convert")
def convert_distraction_to_task(
    distraction_id: uuid.UUID,
    payload: DistractionConvertRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.scalar(
        select(DistractionItem).where(DistractionItem.id == distraction_id, DistractionItem.user_id == current_user.id)
    )
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Distraction item not found")
    if item.status == "converted" and item.converted_task_id:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Already converted to a task")

    if payload.category_id:
        if not db.scalar(select(Category.id).where(Category.id == payload.category_id, Category.user_id == current_user.id)):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Category not found")

    task = Task(
        user_id=current_user.id,
        category_id=payload.category_id,
        title=(payload.title or item.content).strip()[:200],
        priority=payload.priority,
        status="todo",
        estimated_minutes=payload.estimated_minutes,
        metadata_json={"source": "distraction_parking_lot"},
    )
    db.add(task)
    db.flush()

    item.status = "converted"
    item.converted_task_id = task.id
    db.commit()
    db.refresh(item)
    return {"distraction": _serialize_distraction(item), "task_id": str(task.id), "task_title": task.title}


@router.post("/distractions/{distraction_id}/dismiss")
def dismiss_distraction(
    distraction_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.scalar(
        select(DistractionItem).where(DistractionItem.id == distraction_id, DistractionItem.user_id == current_user.id)
    )
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Distraction item not found")
    item.status = "dismissed"
    db.commit()
    db.refresh(item)
    return _serialize_distraction(item)
