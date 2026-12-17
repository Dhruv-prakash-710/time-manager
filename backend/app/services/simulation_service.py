from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.intelligence import RoutinePattern, Simulation
from app.models.life import Activity, Goal, Task
from app.models.user import User


def build_digital_twin_snapshot(db: Session, user: User) -> Dict[str, Any]:
    profile = user.profile
    work_start = profile.work_start_hour if profile else 9
    work_end = profile.work_end_hour if profile else 17
    daily_work_hours = max(1, work_end - work_start)
    commitments = profile.fixed_commitments if profile else []

    fixed_weekly_hours = 0.0
    for c in commitments:
        days = len(c.get("days", [0, 1, 2, 3, 4]))
        mins = (int(c["end_hour"]) * 60 + int(c.get("end_minute", 0))) - (
            int(c["start_hour"]) * 60 + int(c.get("start_minute", 0))
        )
        if mins > 0:
            fixed_weekly_hours += (mins / 60.0) * days

    cutoff = datetime.now(timezone.utc) - timedelta(days=30)
    activities = db.scalars(
        select(Activity).where(Activity.user_id == user.id, Activity.start_time >= cutoff)
    ).all()
    tasks = db.scalars(select(Task).where(Task.user_id == user.id)).all()
    goals = db.scalars(select(Goal).where(Goal.user_id == user.id, Goal.status == "active")).all()
    patterns = db.scalars(
        select(RoutinePattern).where(RoutinePattern.user_id == user.id, RoutinePattern.status == "active")
    ).all()

    avg_task_duration = (
        round(sum(t.actual_minutes for t in tasks if t.actual_minutes > 0) / max(1, sum(1 for t in tasks if t.actual_minutes > 0)), 1)
        if any(t.actual_minutes > 0 for t in tasks)
        else 45.0
    )
    open_task_hours = round(
        sum(t.estimated_minutes for t in tasks if t.status in ("todo", "scheduled", "in_progress", "deferred")) / 60.0,
        1,
    )
    weekly_work_window_hours = round(daily_work_hours * 5.0, 1)
    weekly_goal_demand_hours = round(sum(g.target_hours_per_week for g in goals), 1)
    weekly_free_capacity = round(
        max(0.0, weekly_work_window_hours - fixed_weekly_hours - weekly_goal_demand_hours), 1
    )

    return {
        "disclaimer": "Digital Twin models reflect historical patterns and constraints as probabilistic baselines, not guaranteed future outcomes.",
        "working_hours": {"start_hour": work_start, "end_hour": work_end, "weekly_window_hours": weekly_work_window_hours},
        "fixed_commitments": commitments,
        "fixed_weekly_hours": round(fixed_weekly_hours, 1),
        "active_goals": [
            {"id": str(g.id), "title": g.title, "target_hours_per_week": g.target_hours_per_week, "progress_pct": g.progress_pct}
            for g in goals
        ],
        "weekly_goal_demand_hours": weekly_goal_demand_hours,
        "open_task_backlog_hours": open_task_hours,
        "typical_task_duration_minutes": avg_task_duration,
        "weekly_free_capacity_hours": weekly_free_capacity,
        "historical_activities_30d": len(activities),
        "discovered_patterns_count": len(patterns),
        "top_patterns": [{"title": p.title, "confidence": p.confidence, "sample_size": p.sample_size} for p in patterns[:4]],
    }


def _parse_nl_scenario(prompt: str, baseline: Dict[str, Any]) -> Dict[str, Any]:
    lower = prompt.lower()
    hours_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:hour|hours|hr|hrs)", lower)
    word_numbers = {"one": 1.0, "two": 2.0, "three": 3.0, "four": 4.0, "five": 5.0}
    extracted_hours = float(hours_match.group(1)) if hours_match else None
    if extracted_hours is None:
        for word, val in word_numbers.items():
            if f" {word} " in f" {lower} ":
                extracted_hours = val
                break
    if extracted_hours is None:
        extracted_hours = 1.5

    days_per_week = 5 if ("weekday" in lower or "every work" in lower or "mon-fri" in lower) else (7 if "every day" in lower or "daily" in lower else 1)

    delta_demand_hours = 0.0
    delta_work_window_hours = 0.0
    label = "Added Routine Block"

    if any(k in lower for k in ("reduce", "cut", "less", "remove")):
        if "available" in lower or "work" in lower:
            delta_work_window_hours = -(extracted_hours * days_per_week)
            label = "Reduced Available Capacity"
        else:
            delta_demand_hours = -(extracted_hours * days_per_week)
            label = "Reduced Scheduled Demand"
    elif any(k in lower for k in ("increase available", "extend work", "add working")):
        delta_work_window_hours = extracted_hours * days_per_week
        label = "Expanded Available Capacity"
    else:
        delta_demand_hours = extracted_hours * days_per_week
        label = f"New Commitment (+{round(extracted_hours * days_per_week, 1)}h/wk)"

    return {
        "label": label,
        "hours_per_occurrence": extracted_hours,
        "days_per_week": days_per_week,
        "delta_demand_hours": round(delta_demand_hours, 1),
        "delta_work_window_hours": round(delta_work_window_hours, 1),
    }


def run_what_if_simulation(
    db: Session,
    user: User,
    scenario_prompt: str,
    title: str | None = None,
    override_delta_demand_hours: float | None = None,
    override_delta_capacity_hours: float | None = None,
) -> Simulation:
    baseline = build_digital_twin_snapshot(db, user)
    parsed = _parse_nl_scenario(scenario_prompt, baseline)

    delta_demand = (
        override_delta_demand_hours if override_delta_demand_hours is not None else parsed["delta_demand_hours"]
    )
    delta_capacity = (
        override_delta_capacity_hours if override_delta_capacity_hours is not None else parsed["delta_work_window_hours"]
    )

    base_window = baseline["working_hours"]["weekly_window_hours"]
    base_committed = round(baseline["fixed_weekly_hours"] + baseline["weekly_goal_demand_hours"], 1)
    base_free = baseline["weekly_free_capacity_hours"]

    alt_window = round(max(5.0, base_window + delta_capacity), 1)
    alt_committed = round(max(0.0, base_committed + delta_demand), 1)
    alt_free = round(alt_window - alt_committed, 1)

    conflicts: List[str] = []
    tradeoffs: List[str] = []

    if alt_free < 0:
        deficit = abs(alt_free)
        conflicts.append(f"Weekly capacity deficit of {deficit}h: committed hours exceed working window.")
        tradeoffs.append(f"To absorb this change without burnout, defer {deficit}h/wk of lower-priority goals or tasks.")
    elif alt_free < 3.0:
        tradeoffs.append(f"Buffer shrinks to {alt_free}h/wk, leaving tight recovery margin for unexpected interruptions.")
    else:
        tradeoffs.append(f"Sustainable change: {alt_free}h/wk of flexible capacity remains for backlog and breaks.")

    if delta_demand > 0:
        tradeoffs.append(
            f"Backlog clearance rate may slow unless {round(delta_demand, 1)}h/wk is reallocated from existing categories."
        )

    baseline_summary = {
        "weekly_window_hours": base_window,
        "weekly_committed_hours": base_committed,
        "weekly_free_capacity_hours": base_free,
        "feasibility_pct": round(min(100.0, max(10.0, (1.0 - max(0.0, base_committed - base_window) / max(1.0, base_window)) * 100.0)), 1),
    }
    alternative_summary = {
        "weekly_window_hours": alt_window,
        "weekly_committed_hours": alt_committed,
        "weekly_free_capacity_hours": max(0.0, alt_free),
        "capacity_deficit_hours": round(max(0.0, -alt_free), 1),
        "conflicts": conflicts,
        "feasibility_pct": round(min(100.0, max(10.0, (1.0 - max(0.0, alt_committed - alt_window) / max(1.0, alt_window)) * 100.0)), 1),
        "estimated_consequence": "Feasible with healthy margin" if alt_free >= 3 else ("Tight margin" if alt_free >= 0 else "Overloaded — requires trade-offs"),
    }

    sim = Simulation(
        user_id=user.id,
        title=(title or parsed["label"])[:200],
        scenario_prompt=scenario_prompt,
        scenario_type="what_if",
        parameters_json=parsed,
        baseline_json=baseline_summary,
        alternative_json=alternative_summary,
        tradeoffs_json=tradeoffs,
        is_saved_plan=False,
    )
    db.add(sim)
    db.commit()
    db.refresh(sim)
    return sim
