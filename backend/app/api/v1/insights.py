from __future__ import annotations

import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.intelligence import AIInsight, Feedback, RecommendationAction
from app.models.user import User

router = APIRouter(prefix="/insights", tags=["AI Insights"])


class InsightFeedbackRequest(BaseModel):
    action: str  # dismiss | correct | helpful
    correction_note: Optional[str] = None


@router.get("")
def list_insights(
    include_dismissed: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(AIInsight).where(AIInsight.user_id == current_user.id)
    if not include_dismissed:
        stmt = stmt.where(AIInsight.status == "active")
    insights = db.scalars(stmt.order_by(AIInsight.confidence.desc(), AIInsight.created_at.desc())).all()

    pending_recs = db.scalars(
        select(RecommendationAction)
        .where(RecommendationAction.user_id == current_user.id, RecommendationAction.status == "pending")
        .order_by(RecommendationAction.created_at.desc())
    ).all()

    return {
        "insights": [
            {
                "id": str(i.id),
                "insight_type": i.insight_type,
                "title": i.title,
                "summary": i.summary,
                "evidence_summary": i.evidence_summary,
                "confidence": i.confidence,
                "sample_size": i.sample_size,
                "observation_period": i.observation_period,
                "status": i.status,
                "source": i.source,
                "supporting_data": i.supporting_data,
                "created_at": i.created_at.isoformat(),
            }
            for i in insights
        ],
        "pending_recommendations": [
            {
                "id": str(r.id),
                "action_type": r.action_type,
                "title": r.title,
                "explanation": r.explanation,
                "proposed_changes": r.proposed_changes_json,
                "evidence": r.evidence_json,
                "status": r.status,
                "created_at": r.created_at.isoformat(),
            }
            for r in pending_recs
        ],
    }


@router.post("/{insight_id}/feedback")
def feedback_insight(
    insight_id: uuid.UUID,
    payload: InsightFeedbackRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.action not in ("dismiss", "correct", "helpful"):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Invalid feedback action")

    ins = db.scalar(select(AIInsight).where(AIInsight.id == insight_id, AIInsight.user_id == current_user.id))
    if not ins:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Insight not found")

    if payload.action == "dismiss":
        ins.status = "dismissed"
    elif payload.action == "correct":
        ins.status = "corrected"

    db.add(
        Feedback(
            user_id=current_user.id,
            target_type="insight",
            target_id=ins.id,
            action=payload.action,
            correction_note=payload.correction_note,
        )
    )
    db.commit()
    return {"id": str(ins.id), "status": ins.status}
