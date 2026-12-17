from __future__ import annotations

import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.intelligence import Feedback, RoutinePattern
from app.models.user import User
from app.services.routine_engine import analyze_user_routine

router = APIRouter(prefix="/routine", tags=["Routine Intelligence"])


class PatternFeedbackRequest(BaseModel):
    action: str  # dismiss | correct | helpful
    correction_note: Optional[str] = None


def _serialize_pattern(p: RoutinePattern) -> dict:
    return {
        "id": str(p.id),
        "pattern_type": p.pattern_type,
        "title": p.title,
        "description": p.description,
        "category_name": p.category_name,
        "confidence": p.confidence,
        "sample_size": p.sample_size,
        "observation_period_days": p.observation_period_days,
        "status": p.status,
        "metrics_json": p.metrics_json,
        "last_computed_at": p.last_computed_at.isoformat(),
        "observations": [
            {
                "id": str(o.id),
                "observation_summary": o.observation_summary,
                "observed_at": o.observed_at.isoformat(),
                "evidence_json": o.evidence_json,
            }
            for o in p.observations
        ],
    }


@router.get("/patterns")
def list_routine_patterns(
    include_dismissed: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = (
        select(RoutinePattern)
        .options(joinedload(RoutinePattern.observations))
        .where(RoutinePattern.user_id == current_user.id)
    )
    if not include_dismissed:
        stmt = stmt.where(RoutinePattern.status == "active")
    patterns = db.scalars(stmt.order_by(RoutinePattern.confidence.desc())).unique().all()
    return {"patterns": [_serialize_pattern(p) for p in patterns]}


@router.post("/analyze")
def run_routine_analysis(
    period_days: int = Query(default=30, ge=7, le=180),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    result = analyze_user_routine(db, current_user, period_days=period_days)
    result["patterns"] = [_serialize_pattern(p) for p in result["patterns"]]
    return result


@router.post("/patterns/{pattern_id}/feedback")
def submit_pattern_feedback(
    pattern_id: uuid.UUID,
    payload: PatternFeedbackRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.action not in ("dismiss", "correct", "helpful"):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Invalid feedback action")

    pat = db.scalar(
        select(RoutinePattern).where(RoutinePattern.id == pattern_id, RoutinePattern.user_id == current_user.id)
    )
    if not pat:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Routine pattern not found")

    if payload.action == "dismiss":
        pat.status = "dismissed"
    elif payload.action == "correct":
        pat.status = "corrected"

    db.add(
        Feedback(
            user_id=current_user.id,
            target_type="pattern",
            target_id=pat.id,
            action=payload.action,
            correction_note=payload.correction_note,
        )
    )
    db.commit()
    return {"id": str(pat.id), "status": pat.status}
