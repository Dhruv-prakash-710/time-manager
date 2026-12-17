from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone
from typing import List

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.database import ensure_utc, get_db
from app.core.security import get_current_user
from app.models.intelligence import RecommendationAction
from app.models.life import Task
from app.models.planning import DailyPlan, PlanItem
from app.models.user import User
from app.schemas.planning import (
    AdaptiveRescheduleRequest,
    DailyPlanResponse,
    EnergySuggestRequest,
    GenerateScheduleRequest,
    PlanItemCreate,
    PlanItemResponse,
    PlanItemUpdate,
    PlanRecoveryApplyRequest,
    PlanRecoveryPreviewRequest,
)
from app.services.scheduler_service import (
    generate_schedule_with_ortools,
    get_or_create_daily_plan,
    preview_plan_recovery,
    propose_adaptive_reschedule,
    recalculate_plan_metrics,
    suggest_tasks_by_energy,
)

router = APIRouter(prefix="/plans", tags=["Smart Planner"])


def _to_plan_response(plan: DailyPlan) -> DailyPlanResponse:
    conflicts = recalculate_plan_metrics(plan)
    return DailyPlanResponse(
        id=plan.id,
        plan_date=plan.plan_date,
        total_planned_minutes=plan.total_planned_minutes,
        feasibility_score=plan.feasibility_score,
        status=plan.status,
        notes=plan.notes,
        conflicts=conflicts,
        items=[PlanItemResponse.model_validate(i) for i in sorted(plan.items, key=lambda x: ensure_utc(x.start_time))],
    )


@router.get("", response_model=List[DailyPlanResponse])
def list_plans(
    start_date: date = Query(...),
    end_date: date = Query(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    plans = (
        db.scalars(
            select(DailyPlan)
            .options(joinedload(DailyPlan.items))
            .where(
                DailyPlan.user_id == current_user.id,
                DailyPlan.plan_date >= start_date,
                DailyPlan.plan_date <= end_date,
            )
            .order_by(DailyPlan.plan_date.asc())
        )
        .unique()
        .all()
    )
    return [_to_plan_response(p) for p in plans]


@router.get("/{plan_date}", response_model=DailyPlanResponse)
def get_daily_plan(
    plan_date: date,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    plan = db.scalar(
        select(DailyPlan)
        .options(joinedload(DailyPlan.items))
        .where(DailyPlan.user_id == current_user.id, DailyPlan.plan_date == plan_date)
    )
    if not plan:
        plan = get_or_create_daily_plan(db, current_user, plan_date)
        db.commit()
        db.refresh(plan)
    return _to_plan_response(plan)


@router.post("/generate")
def generate_plan(
    payload: GenerateScheduleRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    plan, unscheduled, summary = generate_schedule_with_ortools(
        db=db,
        user=current_user,
        target_date=payload.plan_date,
        include_breaks=payload.include_breaks,
        respect_preferences=payload.respect_preferences,
        only_task_ids=payload.task_ids,
    )
    return {
        "plan": _to_plan_response(plan),
        "unscheduled_task_ids": [str(t.id) for t in unscheduled],
        "summary": summary,
    }


@router.post("/{plan_date}/items", response_model=DailyPlanResponse, status_code=status.HTTP_201_CREATED)
def add_plan_item(
    plan_date: date,
    payload: PlanItemCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.task_id:
        task = db.scalar(select(Task).where(Task.id == payload.task_id, Task.user_id == current_user.id))
        if not task:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
        if task.status == "todo":
            task.status = "scheduled"

    plan = get_or_create_daily_plan(db, current_user, plan_date)
    item = PlanItem(
        user_id=current_user.id,
        daily_plan_id=plan.id,
        task_id=payload.task_id,
        category_id=payload.category_id,
        title=payload.title.strip(),
        item_type=payload.item_type,
        start_time=payload.start_time,
        end_time=payload.end_time,
        is_locked=payload.is_locked,
        rationale=payload.rationale or "Manually placed on planner",
    )
    db.add(item)
    db.flush()
    db.refresh(plan)
    resp = _to_plan_response(plan)
    db.commit()
    return resp


@router.patch("/items/{item_id}", response_model=DailyPlanResponse)
def update_plan_item(
    item_id: uuid.UUID,
    payload: PlanItemUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.scalar(select(PlanItem).where(PlanItem.id == item_id, PlanItem.user_id == current_user.id))
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Plan item not found")

    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(item, k, v)
    if ensure_utc(item.end_time) <= ensure_utc(item.start_time):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="end_time must be after start_time")

    plan = db.scalar(select(DailyPlan).options(joinedload(DailyPlan.items)).where(DailyPlan.id == item.daily_plan_id))
    assert plan is not None
    resp = _to_plan_response(plan)
    db.commit()
    return resp


@router.delete("/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_plan_item(
    item_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    item = db.scalar(select(PlanItem).where(PlanItem.id == item_id, PlanItem.user_id == current_user.id))
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Plan item not found")
    plan_id = item.daily_plan_id
    db.delete(item)
    db.flush()
    plan = db.scalar(select(DailyPlan).options(joinedload(DailyPlan.items)).where(DailyPlan.id == plan_id))
    if plan:
        recalculate_plan_metrics(plan)
    db.commit()


@router.post("/adaptive-reschedule")
def create_adaptive_reschedule_proposal(
    payload: AdaptiveRescheduleRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rec = propose_adaptive_reschedule(
        db=db,
        user=current_user,
        target_date=payload.plan_date,
        missed_item_id=payload.missed_item_id,
        reason=payload.reason,
    )
    return {
        "id": str(rec.id),
        "title": rec.title,
        "explanation": rec.explanation,
        "status": rec.status,
        "proposed_changes": rec.proposed_changes_json,
    }


@router.post("/recommendations/{recommendation_id}/decide")
def decide_recommendation(
    recommendation_id: uuid.UUID,
    approve: bool = Query(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rec = db.scalar(
        select(RecommendationAction).where(
            RecommendationAction.id == recommendation_id,
            RecommendationAction.user_id == current_user.id,
        )
    )
    if not rec:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Recommendation not found")
    if rec.status != "pending":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Recommendation already decided")

    rec.decided_at = datetime.now(timezone.utc)
    if not approve:
        rec.status = "rejected"
        db.commit()
        return {"id": str(rec.id), "status": rec.status}

    # Apply approved schedule mutations
    moves = rec.proposed_changes_json.get("moves", [])
    for move in moves:
        item_id = move.get("plan_item_id")
        if not item_id:
            continue
        item = db.scalar(select(PlanItem).where(PlanItem.id == uuid.UUID(item_id), PlanItem.user_id == current_user.id))
        if item:
            target_d = date.fromisoformat(move["target_date"])
            target_plan = get_or_create_daily_plan(db, current_user, target_d)
            item.daily_plan_id = target_plan.id
            item.start_time = datetime.fromisoformat(move["proposed_start"])
            item.end_time = datetime.fromisoformat(move["proposed_end"])
            item.status = "rescheduled"
            item.rationale = move.get("why") or "Approved adaptive reschedule"

    rec.status = "approved"
    db.commit()
    return {"id": str(rec.id), "status": rec.status, "applied_moves": len(moves)}


@router.post("/energy-suggest")
def energy_suggest_tasks(
    payload: EnergySuggestRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return suggest_tasks_by_energy(
        db=db,
        user=current_user,
        energy_level=payload.energy_level,
        target_date=payload.plan_date,
        available_minutes=payload.available_minutes,
    )


@router.post("/recovery/preview")
def plan_recovery_preview(
    payload: PlanRecoveryPreviewRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return preview_plan_recovery(db=db, user=current_user, target_date=payload.plan_date)


@router.post("/recovery/apply")
def plan_recovery_apply(
    payload: PlanRecoveryApplyRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    touched_plan_ids = set()
    applied = 0
    for m in payload.moves:
        if ensure_utc(m.proposed_end) <= ensure_utc(m.proposed_start):
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="proposed_end must be after proposed_start")
        item = db.scalar(
            select(PlanItem).where(PlanItem.id == m.plan_item_id, PlanItem.user_id == current_user.id)
        )
        if not item:
            continue
        touched_plan_ids.add(item.daily_plan_id)
        dest_plan = get_or_create_daily_plan(db, current_user, m.target_date)
        touched_plan_ids.add(dest_plan.id)
        item.daily_plan_id = dest_plan.id
        item.start_time = m.proposed_start
        item.end_time = m.proposed_end
        item.status = "rescheduled"
        item.rationale = m.why or "Recovered via Plan Recovery"
        applied += 1

    if payload.recommendation_id:
        rec = db.scalar(
            select(RecommendationAction).where(
                RecommendationAction.id == payload.recommendation_id,
                RecommendationAction.user_id == current_user.id,
            )
        )
        if rec:
            rec.status = "approved"
            rec.decided_at = datetime.now(timezone.utc)

    db.flush()
    for pid in touched_plan_ids:
        p = db.scalar(select(DailyPlan).options(joinedload(DailyPlan.items)).where(DailyPlan.id == pid))
        if p:
            recalculate_plan_metrics(p)

    db.commit()
    return {"status": "applied", "applied_moves": applied}
