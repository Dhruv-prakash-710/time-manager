from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.database import ensure_utc
from app.models.life import Activity, FocusSession, Habit, Task
from app.models.planning import DailyPlan
from app.models.user import User


def _user_tz(user: User) -> ZoneInfo:
    tz_name = user.profile.timezone if user.profile else "UTC"
    try:
        return ZoneInfo(tz_name or "UTC")
    except ZoneInfoNotFoundError:
        return ZoneInfo("UTC")


def compute_momentum_score(db: Session, user: User, target_date: date | None = None) -> Dict[str, Any]:
    """Computes a transparent 0-100 Momentum Score + 7-day trend from real user data."""
    tz = _user_tz(user)
    today = target_date or datetime.now(tz).astimezone(tz).date()
    start_7d = today - timedelta(days=6)
    query_start_dt = datetime.combine(start_7d - timedelta(days=7), datetime.min.time(), tzinfo=tz).astimezone(timezone.utc)

    tasks = list(db.scalars(select(Task).where(Task.user_id == user.id)).all())
    habits = list(
        db.scalars(
            select(Habit)
            .options(joinedload(Habit.completions))
            .where(Habit.user_id == user.id, Habit.is_active.is_(True))
        )
        .unique()
        .all()
    )
    focus_sessions = list(
        db.scalars(
            select(FocusSession).where(
                FocusSession.user_id == user.id,
                FocusSession.status == "completed",
                FocusSession.started_at >= query_start_dt,
            )
        ).all()
    )
    activities = list(
        db.scalars(
            select(Activity).where(
                Activity.user_id == user.id,
                Activity.start_time >= query_start_dt,
            )
        ).all()
    )
    plans = list(
        db.scalars(
            select(DailyPlan)
            .options(joinedload(DailyPlan.items))
            .where(
                DailyPlan.user_id == user.id,
                DailyPlan.plan_date >= start_7d,
                DailyPlan.plan_date <= today,
            )
        )
        .unique()
        .all()
    )
    plan_by_date = {p.plan_date: p for p in plans}

    avail_hours = user.profile.daily_available_hours if user.profile else 6.0
    focus_target_mins = min(60, max(25, int(round(avail_hours * 10))))

    any_historical_activity = bool(
        any(t.status == "completed" for t in tasks)
        or focus_sessions
        or any(h.completions for h in habits)
        or activities
        or plans
    )

    def _score_day(d: date) -> Dict[str, Any]:
        plan = plan_by_date.get(d)
        task_plan_items = [i for i in (plan.items if plan else []) if i.item_type == "task"]

        completed_tasks_d = sum(
            1
            for t in tasks
            if t.status == "completed"
            and t.completed_at is not None
            and ensure_utc(t.completed_at).astimezone(tz).date() == d
        )
        due_or_planned_task_ids = {
            t.id
            for t in tasks
            if t.deadline is not None and ensure_utc(t.deadline).astimezone(tz).date() == d
        }
        for pi in task_plan_items:
            if pi.task_id:
                due_or_planned_task_ids.add(pi.task_id)

        focus_mins_d = sum(
            f.actual_minutes
            for f in focus_sessions
            if ensure_utc(f.started_at).astimezone(tz).date() == d
        )
        focus_count_d = sum(
            1
            for f in focus_sessions
            if ensure_utc(f.started_at).astimezone(tz).date() == d
        )
        logged_acts_d = sum(
            1
            for a in activities
            if ensure_utc(a.start_time).astimezone(tz).date() == d
        )

        # Habits: protect rest days for habits whose weekly target is already achieved
        habits_done_d = 0
        habits_expected_d = 0
        week_window_start = d - timedelta(days=6)
        for h in habits:
            done_on_d = any(c.completed_date == d for c in h.completions)
            week_cnt = sum(1 for c in h.completions if week_window_start <= c.completed_date <= d)
            if done_on_d:
                habits_done_d += 1
                habits_expected_d += 1
            elif week_cnt < h.target_days_per_week:
                habits_expected_d += 1

        completed_plan_blocks = sum(1 for pi in task_plan_items if pi.status == "completed")

        # 1. Task Completion (30)
        expected_tasks_count = len(due_or_planned_task_ids)
        if expected_tasks_count > 0:
            task_app = True
            task_ratio = min(1.0, completed_tasks_d / expected_tasks_count)
            task_label = f"{completed_tasks_d} / {expected_tasks_count} due or planned"
            task_exp = "Completed tasks vs tasks due or scheduled for the day."
        elif completed_tasks_d > 0:
            task_app = True
            task_ratio = 1.0
            task_label = f"{completed_tasks_d} completed"
            task_exp = "Completed tasks proactively without overdue pressure."
        else:
            task_app = False
            task_ratio = 0.0
            task_label = "No tasks scheduled"
            task_exp = "Excluded so unscheduled or rest days are not penalized."

        # 2. Focus Sessions (25)
        if focus_mins_d > 0:
            focus_app = True
            focus_ratio = min(1.0, focus_mins_d / focus_target_mins)
            focus_label = f"{focus_mins_d}m / {focus_target_mins}m"
            focus_exp = f"{focus_count_d} completed session(s) toward a {focus_target_mins}m daily goal."
        elif len(task_plan_items) > 0:
            focus_app = True
            focus_ratio = 0.0
            focus_label = f"0m / {focus_target_mins}m"
            focus_exp = "No completed focus sessions recorded on this scheduled day."
        else:
            focus_app = False
            focus_ratio = 0.0
            focus_label = "Rest / unscheduled"
            focus_exp = "Not penalized when no work blocks are scheduled."

        # 3. Habit Consistency (25)
        if habits_expected_d > 0:
            habit_app = True
            habit_ratio = min(1.0, habits_done_d / habits_expected_d)
            habit_label = f"{habits_done_d} / {habits_expected_d} due"
            habit_exp = "Active habits completed today (weekly rest days respected)."
        elif habits:
            habit_app = False
            habit_ratio = 1.0
            habit_label = "Weekly target met"
            habit_exp = "Weekly habit goals already satisfied — rest day protected."
        else:
            habit_app = False
            habit_ratio = 0.0
            habit_label = "No habits set"
            habit_exp = "Add habits in Habits to include consistency here."

        # 4. Planned vs Completed Activities (20)
        if len(task_plan_items) > 0:
            plan_app = True
            plan_ratio = min(1.0, completed_plan_blocks / len(task_plan_items))
            plan_label = f"{completed_plan_blocks} / {len(task_plan_items)} blocks"
            plan_exp = "Scheduled planner blocks marked completed."
        elif logged_acts_d > 0:
            plan_app = True
            plan_ratio = 1.0
            plan_label = f"{logged_acts_d} logged"
            plan_exp = "Logged activities without rigid schedule constraints."
        else:
            plan_app = False
            plan_ratio = 0.0
            plan_label = "No blocks planned"
            plan_exp = "Unplanned day excluded from schedule adherence penalty."

        pillars = [
            {
                "key": "tasks",
                "label": "Task Completion",
                "max_points": 30,
                "earned_points": round(30 * task_ratio, 1) if task_app else 0.0,
                "applicable": task_app,
                "pct": round(task_ratio * 100, 1) if task_app else None,
                "value_label": task_label,
                "explanation": task_exp,
            },
            {
                "key": "focus",
                "label": "Focus Sessions",
                "max_points": 25,
                "earned_points": round(25 * focus_ratio, 1) if focus_app else 0.0,
                "applicable": focus_app,
                "pct": round(focus_ratio * 100, 1) if focus_app else None,
                "value_label": focus_label,
                "explanation": focus_exp,
            },
            {
                "key": "habits",
                "label": "Habit Consistency",
                "max_points": 25,
                "earned_points": round(25 * habit_ratio, 1) if habit_app else 0.0,
                "applicable": habit_app,
                "pct": round(habit_ratio * 100, 1) if habit_app else None,
                "value_label": habit_label,
                "explanation": habit_exp,
            },
            {
                "key": "plan_adherence",
                "label": "Planned vs Completed",
                "max_points": 20,
                "earned_points": round(20 * plan_ratio, 1) if plan_app else 0.0,
                "applicable": plan_app,
                "pct": round(plan_ratio * 100, 1) if plan_app else None,
                "value_label": plan_label,
                "explanation": plan_exp,
            },
        ]

        applicable_weight = sum(p["max_points"] for p in pillars if p["applicable"])
        has_actions = any([completed_tasks_d > 0, focus_mins_d > 0, habits_done_d > 0, logged_acts_d > 0, completed_plan_blocks > 0])
        is_rest_day = (applicable_weight == 0 and not has_actions and any_historical_activity)

        if applicable_weight > 0:
            earned_total = sum(p["earned_points"] for p in pillars if p["applicable"])
            score = int(max(0, min(100, round((earned_total / applicable_weight) * 100.0))))
        else:
            score = 0

        return {
            "date": d.isoformat(),
            "day": d.strftime("%a"),
            "score": score,
            "has_data": applicable_weight > 0,
            "is_rest_day": is_rest_day,
            "pillars": pillars,
        }

    trend = [_score_day(start_7d + timedelta(days=offset)) for offset in range(7)]
    today_res = trend[-1]
    active_days = [day["score"] for day in trend if day["has_data"]]
    weekly_avg = round(sum(active_days) / len(active_days), 1) if active_days else 0.0

    score_val = today_res["score"]
    if not today_res["has_data"]:
        status_label = "Rest Day" if today_res["is_rest_day"] else "Ready to Start"
    elif score_val >= 80:
        status_label = "Strong Momentum"
    elif score_val >= 55:
        status_label = "Steady Progress"
    else:
        status_label = "Building Up"

    return {
        "date": today.isoformat(),
        "score": today_res["score"],
        "has_data": today_res["has_data"],
        "is_rest_day": today_res["is_rest_day"],
        "status_label": status_label,
        "weekly_average": weekly_avg,
        "breakdown": today_res["pillars"],
        "weekly_trend": [
            {
                "date": d["date"],
                "day": d["day"],
                "score": d["score"] if d["has_data"] else None,
                "is_rest_day": d["is_rest_day"],
            }
            for d in trend
        ],
    }
