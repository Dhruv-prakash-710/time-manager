from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.config import get_settings
from app.core.database import ensure_utc, get_db
from app.core.security import get_current_user
from app.models.intelligence import AIInsight
from app.models.life import Activity, Category, FocusSession, Goal, Habit, Task
from app.models.planning import DailyPlan
from app.models.user import User
from app.schemas.life import ActivityResponse, DashboardSummaryResponse, TaskResponse
from app.services.momentum_service import compute_momentum_score

router = APIRouter(prefix="/dashboard", tags=["Command Center"])


@router.get("/summary", response_model=DashboardSummaryResponse)
def get_dashboard_summary(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    today = datetime.now(timezone.utc).date()
    day_start = datetime.combine(today, datetime.min.time(), tzinfo=timezone.utc)
    day_end = day_start + timedelta(days=1)
    week_start = day_start - timedelta(days=6)

    # Today's plan
    plan = db.scalar(
        select(DailyPlan)
        .options(joinedload(DailyPlan.items))
        .where(DailyPlan.user_id == current_user.id, DailyPlan.plan_date == today)
    )
    planned_minutes_today = plan.total_planned_minutes if plan else 0
    plan_items = (
        [
            {
                "id": str(i.id),
                "daily_plan_id": str(i.daily_plan_id),
                "task_id": str(i.task_id) if i.task_id else None,
                "title": i.title,
                "item_type": i.item_type,
                "start_time": i.start_time.isoformat(),
                "end_time": i.end_time.isoformat(),
                "is_locked": i.is_locked,
                "status": i.status,
                "rationale": i.rationale,
            }
            for i in sorted(plan.items, key=lambda x: ensure_utc(x.start_time))
        ]
        if plan
        else []
    )

    # Activities (last 7 days + today)
    categories = {c.id: c for c in db.scalars(select(Category).where(Category.user_id == current_user.id)).all()}
    week_activities = (
        db.scalars(
            select(Activity)
            .options(joinedload(Activity.tags))
            .where(Activity.user_id == current_user.id, Activity.start_time >= week_start)
            .order_by(Activity.start_time.desc())
        )
        .unique()
        .all()
    )

    logged_minutes_today = 0
    logged_minutes_week = 0
    cat_minutes: dict[str, dict] = {}
    for act in week_activities:
        st = ensure_utc(act.start_time)
        logged_minutes_week += act.duration_minutes
        if day_start <= st < day_end:
            logged_minutes_today += act.duration_minutes
        cat = categories.get(act.category_id) if act.category_id else None
        cname = cat.name if cat else "Uncategorized"
        ccolor = cat.color if cat else "#64748B"
        if cname not in cat_minutes:
            cat_minutes[cname] = {"name": cname, "color": ccolor, "minutes": 0}
        cat_minutes[cname]["minutes"] += act.duration_minutes

    # Also include completed focus sessions from today/week that were not duplicated as activities
    week_focus_sessions = db.scalars(
        select(FocusSession).where(
            FocusSession.user_id == current_user.id,
            FocusSession.status == "completed",
            FocusSession.started_at >= week_start,
        )
    ).all()
    activity_focus_starts = {
        ensure_utc(a.start_time).replace(microsecond=0)
        for a in week_activities
        if a.source == "focus_timer"
    }
    focus_minutes_today = 0
    for fs in week_focus_sessions:
        fs_start = ensure_utc(fs.started_at)
        if day_start <= fs_start < day_end:
            focus_minutes_today += fs.actual_minutes
        if fs_start.replace(microsecond=0) not in activity_focus_starts:
            logged_minutes_week += fs.actual_minutes
            if day_start <= fs_start < day_end:
                logged_minutes_today += fs.actual_minutes

    recent_activities = [
        ActivityResponse(
            id=a.id,
            title=a.title,
            category_id=a.category_id,
            category_name=categories[a.category_id].name if a.category_id and a.category_id in categories else None,
            category_color=categories[a.category_id].color if a.category_id and a.category_id in categories else None,
            task_id=a.task_id,
            start_time=a.start_time,
            end_time=a.end_time,
            duration_minutes=a.duration_minutes,
            notes=a.notes,
            mood_score=a.mood_score,
            energy_score=a.energy_score,
            completion_status=a.completion_status,
            source=a.source,
            interruption_count=a.interruption_count,
            tags=[t.tag for t in a.tags],
            created_at=a.created_at,
        )
        for a in week_activities[:6]
    ]

    # Tasks
    all_tasks = db.scalars(select(Task).where(Task.user_id == current_user.id)).all()
    completed_tasks = sum(1 for t in all_tasks if t.status == "completed")
    pending_tasks = [t for t in all_tasks if t.status in ("todo", "scheduled", "in_progress", "deferred")]
    deadlines = sorted(
        [t for t in pending_tasks if t.deadline is not None],
        key=lambda x: x.deadline,  # type: ignore[arg-type]
    )[:5]

    upcoming_deadlines = [
        TaskResponse(
            id=t.id,
            title=t.title,
            description=t.description,
            category_id=t.category_id,
            goal_id=t.goal_id,
            priority=t.priority,
            status=t.status,
            estimated_minutes=t.estimated_minutes,
            actual_minutes=t.actual_minutes,
            deadline=t.deadline,
            is_flexible=t.is_flexible,
            is_recurring=t.is_recurring,
            recurrence_rule=t.recurrence_rule,
            preferred_time_window=t.preferred_time_window,
            postponement_count=t.postponement_count,
            completed_at=t.completed_at,
            tags=list((t.metadata_json or {}).get("tags", [])),
            depends_on_task_ids=[],
            created_at=t.created_at,
            updated_at=t.updated_at,
        )
        for t in deadlines
    ]

    # Active focus session
    active_focus = db.scalar(
        select(FocusSession)
        .where(FocusSession.user_id == current_user.id, FocusSession.status.in_(["active", "paused"]))
        .order_by(FocusSession.started_at.desc())
    )
    active_focus_dict = (
        {
            "id": str(active_focus.id),
            "title": active_focus.title,
            "planned_minutes": active_focus.planned_minutes,
            "status": active_focus.status,
            "started_at": active_focus.started_at.isoformat(),
        }
        if active_focus
        else None
    )

    # Weekly goals
    goals = db.scalars(select(Goal).where(Goal.user_id == current_user.id, Goal.status == "active")).all()
    weekly_goal_progress = []
    for g in goals[:5]:
        goal_task_ids = {t.id for t in all_tasks if t.goal_id == g.id}
        invested_mins = sum(a.duration_minutes for a in week_activities if a.task_id in goal_task_ids)
        weekly_goal_progress.append(
            {
                "id": str(g.id),
                "title": g.title,
                "target_hours_per_week": g.target_hours_per_week,
                "invested_hours": round(invested_mins / 60.0, 2),
                "progress_pct": g.progress_pct,
            }
        )

    # Insights
    insights = db.scalars(
        select(AIInsight)
        .where(AIInsight.user_id == current_user.id, AIInsight.status == "active")
        .order_by(AIInsight.created_at.desc())
        .limit(4)
    ).all()
    insights_list = [
        {
            "id": str(i.id),
            "title": i.title,
            "summary": i.summary,
            "confidence": i.confidence,
            "sample_size": i.sample_size,
            "evidence_summary": i.evidence_summary,
        }
        for i in insights
    ]

    # Deterministic recommended next action based on real state
    gemini_connected = bool(get_settings().gemini_api_key and get_settings().gemini_api_key.strip())
    ai_status = {
        "gemini_connected": gemini_connected,
        "mode": "gemini" if gemini_connected else "rule_based_demo",
    }

    recommended_next = None
    if not all_tasks and len(week_activities) == 0:
        recommended_next = {
            "title": "Add your first task",
            "reason": "Create a task with a priority and estimated duration so TEMPO can organize your day.",
            "action_href": "/tasks",
            "action_label": "Go to My Tasks",
            "is_demo_fallback": not gemini_connected,
        }
    elif deadlines:
        top_dl = deadlines[0]
        recommended_next = {
            "title": f"Focus on: {top_dl.title}",
            "reason": f"Upcoming deadline ({top_dl.deadline.date().isoformat()}) • est. {top_dl.estimated_minutes}m.",
            "action_href": f"/focus?taskId={top_dl.id}",
            "action_label": "Start Focus Session",
            "is_demo_fallback": not gemini_connected,
        }
    elif pending_tasks:
        top_task = sorted(pending_tasks, key=lambda t: t.priority)[0]
        recommended_next = {
            "title": f"Work on: {top_task.title}",
            "reason": f"Highest priority open task (est. {top_task.estimated_minutes}m).",
            "action_href": f"/focus?taskId={top_task.id}",
            "action_label": "Start Focus Session",
            "is_demo_fallback": not gemini_connected,
        }

    # Habits summary & 7-day productivity series
    habits = (
        db.scalars(
            select(Habit)
            .options(joinedload(Habit.completions))
            .where(Habit.user_id == current_user.id, Habit.is_active.is_(True))
        )
        .unique()
        .all()
    )
    habits_completed_today = sum(1 for h in habits if any(c.completed_date == today for c in h.completions))
    habit_consistency = 0.0
    if habits:
        rates = []
        for h in habits:
            last7 = sum(1 for c in h.completions if (today - timedelta(days=6)) <= c.completed_date <= today)
            rates.append(min(100.0, (last7 / max(1, h.target_days_per_week)) * 100.0))
        habit_consistency = round(sum(rates) / len(rates), 1)

    habit_summary = {
        "total_habits": len(habits),
        "completed_today": habits_completed_today,
        "weekly_consistency_pct": habit_consistency,
    }

    weekly_productivity_series = []
    for offset in range(6, -1, -1):
        d = today - timedelta(days=offset)
        day_mins = sum(
            a.duration_minutes
            for a in week_activities
            if ensure_utc(a.start_time).date() == d
        )
        day_tasks = sum(
            1
            for t in all_tasks
            if t.completed_at is not None and ensure_utc(t.completed_at).date() == d
        )
        weekly_productivity_series.append(
            {
                "date": d.isoformat(),
                "day": d.strftime("%a"),
                "hours": round(day_mins / 60.0, 2),
                "completed_tasks": day_tasks,
            }
        )

    completed_tasks_today = sum(
        1 for t in all_tasks if t.completed_at is not None and ensure_utc(t.completed_at).date() == today
    )

    # Honest daily progress based on today's scheduled items + today's habits (never fabricated)
    today_plan_count = len(plan_items)
    today_plan_done = sum(1 for i in plan_items if i["status"] == "completed")
    daily_units_total = today_plan_count + len(habits)
    daily_units_done = today_plan_done + habits_completed_today
    if daily_units_total > 0:
        daily_progress_pct = round((daily_units_done / daily_units_total) * 100.0, 1)
        daily_progress_basis = "today_schedule_and_habits"
    elif len(all_tasks) > 0:
        daily_progress_pct = round((completed_tasks / len(all_tasks)) * 100.0, 1)
        daily_progress_basis = "overall_tasks"
    else:
        daily_progress_pct = 0.0
        daily_progress_basis = "no_items"

    return DashboardSummaryResponse(
        date=today,
        greeting_name=(current_user.profile.display_name if current_user.profile else "") or current_user.email.split("@")[0],
        planned_minutes_today=planned_minutes_today,
        logged_minutes_today=logged_minutes_today,
        logged_minutes_week=logged_minutes_week,
        focus_minutes_today=focus_minutes_today,
        completed_tasks_count=completed_tasks,
        completed_tasks_today=completed_tasks_today,
        pending_tasks_count=len(pending_tasks),
        upcoming_deadlines=upcoming_deadlines,
        active_focus_session=active_focus_dict,
        today_plan_items=plan_items,
        recent_activities=recent_activities,
        time_distribution_week=sorted(cat_minutes.values(), key=lambda x: x["minutes"], reverse=True),
        weekly_goal_progress=weekly_goal_progress,
        habit_summary=habit_summary,
        weekly_productivity_series=weekly_productivity_series,
        daily_progress_pct=daily_progress_pct,
        daily_progress_basis=daily_progress_basis,
        ai_insights=insights_list,
        ai_status=ai_status,
        recommended_next_action=recommended_next,
        momentum=compute_momentum_score(db=db, user=current_user, target_date=today),
    )
