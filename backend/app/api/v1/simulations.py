from __future__ import annotations

import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.database import ensure_utc, get_db
from app.core.security import get_current_user
from app.models.intelligence import RecommendationAction, Simulation
from app.models.life import Activity, Category, FocusSession
from app.models.planning import DailyPlan
from app.models.user import User
from app.services.prediction_service import compute_predictive_intelligence
from app.services.simulation_service import build_digital_twin_snapshot, run_what_if_simulation

router = APIRouter(prefix="/simulations", tags=["Digital Twin, Simulator & Life Replay"])


class WhatIfRequest(BaseModel):
    scenario_prompt: str = Field(min_length=3, max_length=1000)
    title: Optional[str] = Field(default=None, max_length=200)
    override_delta_demand_hours: Optional[float] = None
    override_delta_capacity_hours: Optional[float] = None


def _serialize_sim(s: Simulation) -> dict:
    return {
        "id": str(s.id),
        "title": s.title,
        "scenario_prompt": s.scenario_prompt,
        "scenario_type": s.scenario_type,
        "parameters": s.parameters_json,
        "baseline": s.baseline_json,
        "alternative": s.alternative_json,
        "tradeoffs": s.tradeoffs_json,
        "is_saved_plan": s.is_saved_plan,
        "created_at": s.created_at.isoformat(),
    }


@router.get("/digital-twin")
def get_digital_twin(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return build_digital_twin_snapshot(db, current_user)


@router.get("/predictions")
def get_predictions(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return compute_predictive_intelligence(db, current_user)


@router.get("")
def list_simulations(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    sims = db.scalars(
        select(Simulation).where(Simulation.user_id == current_user.id).order_by(Simulation.created_at.desc())
    ).all()
    return {"simulations": [_serialize_sim(s) for s in sims]}


@router.post("", status_code=status.HTTP_201_CREATED)
def create_what_if_simulation(
    payload: WhatIfRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sim = run_what_if_simulation(
        db=db,
        user=current_user,
        scenario_prompt=payload.scenario_prompt,
        title=payload.title,
        override_delta_demand_hours=payload.override_delta_demand_hours,
        override_delta_capacity_hours=payload.override_delta_capacity_hours,
    )
    return _serialize_sim(sim)


@router.post("/{simulation_id}/save-plan")
def save_simulation_as_proposed_plan(
    simulation_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sim = db.scalar(
        select(Simulation).where(Simulation.id == simulation_id, Simulation.user_id == current_user.id)
    )
    if not sim:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Simulation not found")
    sim.is_saved_plan = True
    rec = RecommendationAction(
        user_id=current_user.id,
        action_type="simulation_plan",
        title=f"Proposed Plan: {sim.title}",
        explanation=f"Saved from What-If scenario '{sim.scenario_prompt}'. Review trade-offs before applying.",
        proposed_changes_json={"simulation_id": str(sim.id), "alternative": sim.alternative_json},
        evidence_json={"baseline": sim.baseline_json, "tradeoffs": sim.tradeoffs_json},
        status="pending",
    )
    db.add(rec)
    db.commit()
    return {"simulation": _serialize_sim(sim), "recommendation_id": str(rec.id)}


@router.get("/life-replay")
def get_life_replay(
    target_date: date = Query(default_factory=lambda: datetime.now(timezone.utc).date()),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    tz_name = current_user.profile.timezone if current_user.profile else "UTC"
    try:
        tz = ZoneInfo(tz_name or "UTC")
    except ZoneInfoNotFoundError:
        tz = ZoneInfo("UTC")

    day_start = datetime.combine(target_date, time.min, tzinfo=tz).astimezone(timezone.utc)
    day_end = day_start + timedelta(days=1)

    plan = db.scalar(
        select(DailyPlan)
        .options(joinedload(DailyPlan.items))
        .where(DailyPlan.user_id == current_user.id, DailyPlan.plan_date == target_date)
    )
    activities = db.scalars(
        select(Activity)
        .where(Activity.user_id == current_user.id, Activity.start_time >= day_start, Activity.start_time < day_end)
        .order_by(Activity.start_time.asc())
    ).all()
    categories = {c.id: c for c in db.scalars(select(Category).where(Category.user_id == current_user.id)).all()}
    focus_sessions = db.scalars(
        select(FocusSession)
        .where(FocusSession.user_id == current_user.id, FocusSession.started_at >= day_start, FocusSession.started_at < day_end)
        .order_by(FocusSession.started_at.asc())
    ).all()

    planned_blocks = [
        {
            "id": str(i.id),
            "title": i.title,
            "item_type": i.item_type,
            "status": i.status,
            "start_time": ensure_utc(i.start_time).isoformat(),
            "end_time": ensure_utc(i.end_time).isoformat(),
            "duration_minutes": max(0, int((ensure_utc(i.end_time) - ensure_utc(i.start_time)).total_seconds() // 60)),
        }
        for i in (sorted(plan.items, key=lambda x: ensure_utc(x.start_time)) if plan else [])
    ]

    actual_blocks = [
        {
            "id": str(a.id),
            "title": a.title,
            "category": categories[a.category_id].name if a.category_id and a.category_id in categories else "Uncategorized",
            "color": categories[a.category_id].color if a.category_id and a.category_id in categories else "#38BDF8",
            "completion_status": a.completion_status,
            "interruption_count": a.interruption_count,
            "start_time": ensure_utc(a.start_time).isoformat(),
            "end_time": ensure_utc(a.end_time).isoformat(),
            "duration_minutes": a.duration_minutes,
            "notes": a.notes,
        }
        for a in activities
    ]

    # Compute unplanned gaps between logged activities inside working hours
    unplanned_gaps = []
    for idx in range(1, len(activities)):
        prev_end = ensure_utc(activities[idx - 1].end_time)
        curr_start = ensure_utc(activities[idx].start_time)
        gap_mins = int((curr_start - prev_end).total_seconds() // 60)
        if gap_mins >= 15:
            unplanned_gaps.append(
                {
                    "start_time": prev_end.isoformat(),
                    "end_time": curr_start.isoformat(),
                    "duration_minutes": gap_mins,
                }
            )

    planned_total = sum(b["duration_minutes"] for b in planned_blocks if b["item_type"] in ("task", "fixed_commitment"))
    actual_total = sum(b["duration_minutes"] for b in actual_blocks)

    return {
        "date": target_date.isoformat(),
        "has_records": bool(planned_blocks or actual_blocks),
        "planned_blocks": planned_blocks,
        "actual_blocks": actual_blocks,
        "focus_sessions": [
            {
                "id": str(f.id),
                "title": f.title,
                "actual_minutes": f.actual_minutes,
                "interruption_count": f.interruption_count,
                "interruption_notes": f.interruption_notes,
                "status": f.status,
            }
            for f in focus_sessions
        ],
        "unplanned_gaps": unplanned_gaps,
        "summary": {
            "planned_minutes": planned_total,
            "actual_minutes": actual_total,
            "deviation_minutes": actual_total - planned_total,
            "unfinished_planned_count": sum(1 for b in planned_blocks if b["status"] in ("planned", "missed")),
            "total_interruptions": sum(a.interruption_count for a in activities),
        },
    }
