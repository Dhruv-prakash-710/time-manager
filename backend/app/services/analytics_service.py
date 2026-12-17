from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.database import ensure_utc
from app.models.life import Activity, Category, FocusSession, Goal, Habit, Task
from app.models.planning import DailyPlan
from app.models.user import User


def _user_tz(user: User) -> ZoneInfo:
    tz_name = user.profile.timezone if user.profile else "UTC"
    try:
        return ZoneInfo(tz_name or "UTC")
    except ZoneInfoNotFoundError:
        return ZoneInfo("UTC")


def compute_time_analytics(
    db: Session,
    user: User,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    category_id: Optional[uuid.UUID] = None,
    goal_id: Optional[uuid.UUID] = None,
    completion_status: Optional[str] = None,
) -> Dict[str, Any]:
    now_utc = datetime.now(timezone.utc)
    tz = _user_tz(user)
    end_d = end_date or now_utc.astimezone(tz).date()
    start_d = start_date or (end_d - timedelta(days=29))

    start_dt = datetime.combine(start_d, datetime.min.time(), tzinfo=tz).astimezone(timezone.utc)
    end_dt = datetime.combine(end_d + timedelta(days=1), datetime.min.time(), tzinfo=tz).astimezone(timezone.utc)

    categories = {c.id: c for c in db.scalars(select(Category).where(Category.user_id == user.id)).all()}
    goals = {g.id: g for g in db.scalars(select(Goal).where(Goal.user_id == user.id)).all()}
    tasks = db.scalars(select(Task).where(Task.user_id == user.id)).all()
    task_map = {t.id: t for t in tasks}

    act_stmt = select(Activity).where(
        Activity.user_id == user.id,
        Activity.start_time >= start_dt,
        Activity.start_time < end_dt,
    )
    if category_id:
        act_stmt = act_stmt.where(Activity.category_id == category_id)
    if completion_status:
        act_stmt = act_stmt.where(Activity.completion_status == completion_status)

    activities = db.scalars(act_stmt.order_by(Activity.start_time.asc())).all()
    if goal_id:
        goal_task_ids = {t.id for t in tasks if t.goal_id == goal_id}
        activities = [a for a in activities if a.task_id in goal_task_ids]

    plans = (
        db.scalars(
            select(DailyPlan)
            .options(joinedload(DailyPlan.items))
            .where(
                DailyPlan.user_id == user.id,
                DailyPlan.plan_date >= start_d,
                DailyPlan.plan_date <= end_d,
            )
        )
        .unique()
        .all()
    )

    focus_sessions = db.scalars(
        select(FocusSession).where(
            FocusSession.user_id == user.id,
            FocusSession.started_at >= start_dt,
            FocusSession.started_at < end_dt,
        )
    ).all()

    total_logged_minutes = sum(a.duration_minutes for a in activities)
    total_planned_minutes = sum(p.total_planned_minutes for p in plans)
    total_interruptions = sum(a.interruption_count for a in activities)

    # Category distribution
    cat_totals: Dict[str, Dict[str, Any]] = {}
    for a in activities:
        cat = categories.get(a.category_id) if a.category_id else None
        key = str(cat.id) if cat else "uncategorized"
        if key not in cat_totals:
            cat_totals[key] = {
                "category_id": str(cat.id) if cat else None,
                "name": cat.name if cat else "Uncategorized",
                "color": cat.color if cat else "#64748B",
                "minutes": 0,
                "sessions": 0,
            }
        cat_totals[key]["minutes"] += a.duration_minutes
        cat_totals[key]["sessions"] += 1

    # Goal-wise allocation
    goal_totals: Dict[str, Dict[str, Any]] = {}
    for a in activities:
        t = task_map.get(a.task_id) if a.task_id else None
        g = goals.get(t.goal_id) if t and t.goal_id else None
        key = str(g.id) if g else "unlinked"
        if key not in goal_totals:
            goal_totals[key] = {"goal_id": str(g.id) if g else None, "title": g.title if g else "Unlinked to Goal", "minutes": 0}
        goal_totals[key]["minutes"] += a.duration_minutes

    # 7 x 24 Heatmap (weekday 0=Mon..6=Sun, hour 0..23)
    heatmap: Dict[tuple[int, int], int] = defaultdict(int)
    daily_logged: Dict[date, int] = defaultdict(int)
    daily_categories_seq: Dict[date, List[Optional[uuid.UUID]]] = defaultdict(list)

    for a in activities:
        st_local = ensure_utc(a.start_time).astimezone(tz)
        heatmap[(st_local.weekday(), st_local.hour)] += a.duration_minutes
        daily_logged[st_local.date()] += a.duration_minutes
        daily_categories_seq[st_local.date()].append(a.category_id)

    heatmap_list = [
        {"weekday": wd, "hour": hr, "minutes": mins}
        for (wd, hr), mins in sorted(heatmap.items())
    ]

    # Planned vs Actual daily series
    plan_by_day = {p.plan_date: p.total_planned_minutes for p in plans}
    all_days = sorted(set(plan_by_day.keys()) | set(daily_logged.keys()))
    planned_vs_actual = [
        {
            "date": d.isoformat(),
            "planned_minutes": plan_by_day.get(d, 0),
            "actual_minutes": daily_logged.get(d, 0),
        }
        for d in all_days
    ]

    # Estimation accuracy: 1 - mean(|actual - est| / est)
    est_tasks = [t for t in tasks if t.actual_minutes > 0 and t.estimated_minutes > 0]
    estimation_accuracy_pct: Optional[float] = None
    if est_tasks:
        errs = [min(1.0, abs(t.actual_minutes - t.estimated_minutes) / t.estimated_minutes) for t in est_tasks]
        estimation_accuracy_pct = round((1.0 - sum(errs) / len(errs)) * 100.0, 1)

    # Time leakage: minutes in partial/interrupted activities + unlogged portion of planned time
    interrupted_or_partial_mins = sum(
        a.duration_minutes for a in activities if a.completion_status in ("partial", "interrupted")
    )
    planned_gap_mins = max(0, total_planned_minutes - total_logged_minutes) if total_planned_minutes > 0 else 0
    time_leakage_minutes = interrupted_or_partial_mins + planned_gap_mins

    # Context switching: category transitions across ordered activities per day
    switches = 0
    for d, seq in daily_categories_seq.items():
        for i in range(1, len(seq)):
            if seq[i] != seq[i - 1]:
                switches += 1
    avg_daily_context_switches = round(switches / max(1, len(daily_categories_seq)), 2) if daily_categories_seq else 0.0

    # Weekly comparison (current 7d inside window vs prior 7d)
    last_7_cutoff = end_d - timedelta(days=6)
    prev_7_cutoff = end_d - timedelta(days=13)
    curr_week_mins = sum(m for d, m in daily_logged.items() if last_7_cutoff <= d <= end_d)
    prev_week_mins = sum(m for d, m in daily_logged.items() if prev_7_cutoff <= d < last_7_cutoff)
    week_delta_pct = (
        round(((curr_week_mins - prev_week_mins) / prev_week_mins) * 100.0, 1) if prev_week_mins > 0 else None
    )

    # Task completion trends (last 7 days within window)
    completed_tasks = [t for t in tasks if t.status == "completed"]
    completed_in_window = [
        t for t in completed_tasks if t.completed_at and start_dt <= ensure_utc(t.completed_at) < end_dt
    ]
    daily_task_completion = []
    for offset in range(6, -1, -1):
        d = end_d - timedelta(days=offset)
        day_done = sum(
            1 for t in completed_tasks if t.completed_at and ensure_utc(t.completed_at).astimezone(tz).date() == d
        )
        day_mins = daily_logged.get(d, 0)
        day_focus = sum(
            f.actual_minutes
            for f in focus_sessions
            if f.status == "completed" and ensure_utc(f.started_at).astimezone(tz).date() == d
        )
        daily_task_completion.append(
            {
                "date": d.isoformat(),
                "day": d.strftime("%a"),
                "completed_tasks": day_done,
                "logged_hours": round(day_mins / 60.0, 2),
                "focus_minutes": day_focus,
            }
        )

    total_focus_minutes = sum(f.actual_minutes for f in focus_sessions if f.status == "completed")

    # Habit consistency
    habits = (
        db.scalars(
            select(Habit)
            .options(joinedload(Habit.completions))
            .where(Habit.user_id == user.id, Habit.is_active.is_(True))
        )
        .unique()
        .all()
    )
    habit_consistency_pct = 0.0
    if habits:
        rates = []
        for h in habits:
            cnt = sum(1 for c in h.completions if last_7_cutoff <= c.completed_date <= end_d)
            rates.append(min(100.0, (cnt / max(1, h.target_days_per_week)) * 100.0))
        habit_consistency_pct = round(sum(rates) / len(rates), 1)

    has_any_data = bool(activities or completed_in_window or focus_sessions or habits)

    return {
        "sufficient_data": has_any_data,
        "date_range": {"start": start_d.isoformat(), "end": end_d.isoformat()},
        "summary": {
            "total_logged_minutes": total_logged_minutes,
            "total_planned_minutes": total_planned_minutes,
            "total_focus_minutes": total_focus_minutes,
            "completed_tasks_count": len(completed_in_window),
            "habit_consistency_pct": habit_consistency_pct,
            "activity_count": len(activities),
            "focus_session_count": len(focus_sessions),
            "total_interruptions": total_interruptions,
            "interruptions_per_hour": round(total_interruptions / max(1.0, total_logged_minutes / 60.0), 2)
            if total_logged_minutes > 0
            else 0.0,
            "estimation_accuracy_pct": estimation_accuracy_pct,
            "time_leakage_minutes": time_leakage_minutes,
            "avg_daily_context_switches": avg_daily_context_switches,
            "current_week_minutes": curr_week_mins,
            "previous_week_minutes": prev_week_mins,
            "week_over_week_delta_pct": week_delta_pct,
        },
        "daily_task_completion": daily_task_completion,
        "category_distribution": sorted(cat_totals.values(), key=lambda x: x["minutes"], reverse=True),
        "goal_allocation": sorted(goal_totals.values(), key=lambda x: x["minutes"], reverse=True),
        "heatmap": heatmap_list,
        "planned_vs_actual": planned_vs_actual,
        "focus_history": [
            {
                "id": str(f.id),
                "title": f.title,
                "planned_minutes": f.planned_minutes,
                "actual_minutes": f.actual_minutes,
                "interruption_count": f.interruption_count,
                "status": f.status,
                "started_at": ensure_utc(f.started_at).isoformat(),
            }
            for f in focus_sessions
        ],
        "formulas": {
            "estimation_accuracy_pct": "100 * (1 - mean(min(1, |actual - estimated| / estimated))) over tasks with logged actuals",
            "time_leakage_minutes": "sum(partial/interrupted activity minutes) + max(0, total_planned_minutes - total_logged_minutes)",
            "interruptions_per_hour": "total_interruptions / max(1, total_logged_hours)",
            "avg_daily_context_switches": "mean(count of consecutive category changes per active day)",
        },
    }
