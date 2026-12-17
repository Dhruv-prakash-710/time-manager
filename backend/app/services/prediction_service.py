from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List

import numpy as np
from sklearn.linear_model import Ridge
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import ensure_utc
from app.models.life import Activity, Goal, Task
from app.models.user import User

SKLEARN_MIN_SAMPLES = 8


def compute_predictive_intelligence(db: Session, user: User) -> Dict[str, Any]:
    """Combines statistical baselines with Scikit-learn Ridge regression once enough task history exists."""
    tasks = db.scalars(select(Task).where(Task.user_id == user.id)).all()
    goals = db.scalars(select(Goal).where(Goal.user_id == user.id, Goal.status == "active")).all()
    cutoff_30 = datetime.now(timezone.utc) - timedelta(days=30)
    activities = db.scalars(
        select(Activity).where(Activity.user_id == user.id, Activity.start_time >= cutoff_30)
    ).all()

    profile = user.profile
    work_hours_per_day = max(1, (profile.work_end_hour - profile.work_start_hour) if profile else 8)
    fixed_mins_per_week = 0
    if profile and profile.fixed_commitments:
        for fc in profile.fixed_commitments:
            days_count = len(fc.get("days", [0, 1, 2, 3, 4]))
            dur = (int(fc["end_hour"]) * 60 + int(fc.get("end_minute", 0))) - (
                int(fc["start_hour"]) * 60 + int(fc.get("start_minute", 0))
            )
            if dur > 0:
                fixed_mins_per_week += dur * days_count

    weekly_work_capacity_mins = work_hours_per_day * 5 * 60 - fixed_mins_per_week
    weekly_work_capacity_mins = max(60, weekly_work_capacity_mins)

    completed_with_actual = [t for t in tasks if t.actual_minutes > 0 and t.estimated_minutes > 0]
    use_sklearn = len(completed_with_actual) >= SKLEARN_MIN_SAMPLES

    model = None
    residual_std = 15.0
    baseline_ratio = 1.0

    if use_sklearn:
        X = np.array(
            [[t.estimated_minutes, t.priority, t.postponement_count] for t in completed_with_actual],
            dtype=float,
        )
        y = np.array([t.actual_minutes for t in completed_with_actual], dtype=float)
        model = Ridge(alpha=1.0)
        model.fit(X, y)
        preds = model.predict(X)
        residual_std = float(max(10.0, np.std(y - preds)))
    elif completed_with_actual:
        ratios = [t.actual_minutes / t.estimated_minutes for t in completed_with_actual]
        baseline_ratio = float(np.median(ratios))
        residual_std = float(max(10.0, np.std([t.actual_minutes - t.estimated_minutes * baseline_ratio for t in completed_with_actual])))

    open_tasks = [t for t in tasks if t.status in ("todo", "scheduled", "in_progress", "deferred")]
    now = datetime.now(timezone.utc)
    task_predictions: List[Dict[str, Any]] = []
    total_predicted_open_mins = 0

    for t in open_tasks[:25]:
        if model is not None:
            pred_val = float(model.predict(np.array([[t.estimated_minutes, t.priority, t.postponement_count]], dtype=float))[0])
            method = "scikit_learn_ridge"
        else:
            pred_val = float(t.estimated_minutes * baseline_ratio)
            method = "statistical_baseline" if completed_with_actual else "prior_estimate_only"

        pred_mins = max(5, int(round(pred_val)))
        low_mins = max(5, int(round(pred_mins - residual_std)))
        high_mins = int(round(pred_mins + residual_std))
        total_predicted_open_mins += pred_mins

        deadline_risk = "none"
        if t.deadline:
            dl = ensure_utc(t.deadline)
            hours_until = (dl - now).total_seconds() / 3600.0
            if hours_until <= 0 or (pred_mins / 60.0) > hours_until * 0.8:
                deadline_risk = "high"
            elif hours_until < 48 and len(open_tasks) >= 4:
                deadline_risk = "medium"
            else:
                deadline_risk = "low"

        task_predictions.append(
            {
                "task_id": str(t.id),
                "title": t.title,
                "estimated_minutes": t.estimated_minutes,
                "predicted_minutes": pred_mins,
                "confidence_interval_minutes": [low_mins, high_mins],
                "deadline_risk": deadline_risk,
                "postponement_count": t.postponement_count,
                "model_used": method,
            }
        )

    postponement_alerts = [
        {
            "task_id": str(t.id),
            "title": t.title,
            "postponement_count": t.postponement_count,
            "recommendation": "Break into smaller <=45m subtasks or schedule in your peak morning window.",
        }
        for t in open_tasks
        if t.postponement_count >= 2
    ]

    # Weekly workload forecast
    load_ratio = total_predicted_open_mins / max(1, weekly_work_capacity_mins)
    feasibility = "sustainable" if load_ratio <= 0.85 else ("tight" if load_ratio <= 1.05 else "overloaded")

    goal_forecasts = []
    for g in goals:
        linked = [t for t in tasks if t.goal_id == g.id]
        open_linked_mins = sum(t.estimated_minutes for t in linked if t.status != "completed")
        weeks_needed = round(open_linked_mins / max(30.0, g.target_hours_per_week * 60.0), 1) if open_linked_mins > 0 else 0.0
        goal_forecasts.append(
            {
                "goal_id": str(g.id),
                "title": g.title,
                "progress_pct": g.progress_pct,
                "remaining_estimated_hours": round(open_linked_mins / 60.0, 1),
                "estimated_weeks_at_target_pace": weeks_needed,
            }
        )

    return {
        "disclaimer": "All forecasts include uncertainty bounds derived from your historical records and are estimates, not guaranteed outcomes.",
        "model_status": {
            "active_engine": "scikit_learn_ridge" if use_sklearn else "statistical_baseline",
            "completed_task_samples": len(completed_with_actual),
            "sklearn_activation_threshold": SKLEARN_MIN_SAMPLES,
            "activity_samples_30d": len(activities),
        },
        "capacity_forecast": {
            "weekly_available_minutes": weekly_work_capacity_mins,
            "predicted_open_workload_minutes": total_predicted_open_mins,
            "utilization_ratio": round(load_ratio, 2),
            "workload_status": feasibility,
        },
        "task_predictions": task_predictions,
        "postponement_alerts": postponement_alerts,
        "goal_forecasts": goal_forecasts,
    }
