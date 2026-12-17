from __future__ import annotations

import uuid
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.user import User
from app.services.analytics_service import compute_time_analytics
from app.services.momentum_service import compute_momentum_score

router = APIRouter(prefix="/analytics", tags=["Time Intelligence"])


@router.get("/overview")
def get_analytics_overview(
    start_date: Optional[date] = Query(default=None),
    end_date: Optional[date] = Query(default=None),
    category_id: Optional[uuid.UUID] = Query(default=None),
    goal_id: Optional[uuid.UUID] = Query(default=None),
    completion_status: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return compute_time_analytics(
        db=db,
        user=current_user,
        start_date=start_date,
        end_date=end_date,
        category_id=category_id,
        goal_id=goal_id,
        completion_status=completion_status,
    )


@router.get("/momentum")
def get_momentum_score(
    target_date: Optional[date] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return compute_momentum_score(db=db, user=current_user, target_date=target_date)
