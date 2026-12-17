from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.life import Goal, Task
from app.models.system import AgentRun, Notification
from app.models.user import User
from app.services.analytics_service import compute_time_analytics
from app.services.routine_engine import analyze_user_routine

router = APIRouter(prefix="/reports", tags=["Reports & Automation"])


@router.get("/briefing")
def get_daily_briefing(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    today = datetime.now(timezone.utc).date()
    analytics = compute_time_analytics(db, current_user, start_date=today - timedelta(days=6), end_date=today)
    open_tasks = db.scalars(
        select(Task)
        .where(Task.user_id == current_user.id, Task.status.in_(["todo", "scheduled", "in_progress", "deferred"]))
        .order_by(Task.priority.asc(), Task.deadline.asc().nullslast())
        .limit(5)
    ).all()
    return {
        "date": today.isoformat(),
        "greeting_name": (current_user.profile.display_name if current_user.profile else "") or current_user.email,
        "last_7_days_summary": analytics["summary"],
        "top_priorities": [
            {
                "id": str(t.id),
                "title": t.title,
                "priority": t.priority,
                "estimated_minutes": t.estimated_minutes,
                "deadline": t.deadline.isoformat() if t.deadline else None,
            }
            for t in open_tasks
        ],
    }


@router.get("/periodic")
def get_periodic_report(
    period: str = Query(default="weekly", pattern="^(weekly|monthly)$"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    days = 7 if period == "weekly" else 30
    end_d = datetime.now(timezone.utc).date()
    start_d = end_d - timedelta(days=days - 1)
    analytics = compute_time_analytics(db, current_user, start_date=start_d, end_date=end_d)
    goals = db.scalars(select(Goal).where(Goal.user_id == current_user.id)).all()

    return {
        "period": period,
        "date_range": analytics["date_range"],
        "sufficient_data": analytics["sufficient_data"],
        "metrics": analytics["summary"],
        "category_distribution": analytics["category_distribution"],
        "goal_allocation": analytics["goal_allocation"],
        "goals_snapshot": [
            {"title": g.title, "status": g.status, "progress_pct": g.progress_pct} for g in goals
        ],
        "formulas": analytics["formulas"],
    }


@router.post("/automation/run")
def trigger_automation_job(
    job_type: str = Query(..., pattern="^(daily_briefing|weekly_report|deadline_reminders|routine_analysis)$"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    run = AgentRun(
        user_id=current_user.id,
        job_type=job_type,
        provider="internal",
        model_name="deterministic-automation",
        status="running",
        started_at=now,
    )
    db.add(run)
    db.flush()

    note_title = ""
    note_body = ""
    if job_type == "routine_analysis":
        res = analyze_user_routine(db, current_user, period_days=30)
        note_title = "Routine Analysis Completed"
        note_body = res["message"]
    elif job_type == "deadline_reminders":
        soon = now + timedelta(hours=48)
        due_tasks = db.scalars(
            select(Task).where(
                Task.user_id == current_user.id,
                Task.status.in_(["todo", "scheduled", "in_progress"]),
                Task.deadline.is_not(None),
                Task.deadline <= soon,
            )
        ).all()
        note_title = f"Deadline Check: {len(due_tasks)} task(s) due within 48h"
        note_body = ", ".join(t.title for t in due_tasks) if due_tasks else "No urgent deadlines in the next 48 hours."
    elif job_type == "daily_briefing":
        brief = get_daily_briefing(current_user=current_user, db=db)
        note_title = f"Daily Briefing ({brief['date']})"
        note_body = f"Open top priorities: {len(brief['top_priorities'])}. Logged last 7d: {brief['last_7_days_summary']['total_logged_minutes']}m."
    else:
        rep = get_periodic_report(period="weekly", current_user=current_user, db=db)
        note_title = "Weekly Intelligence Report Ready"
        note_body = f"Logged {rep['metrics']['total_logged_minutes']}m across {rep['metrics']['activity_count']} activities."

    db.add(Notification(user_id=current_user.id, notification_type=job_type, title=note_title, body=note_body))
    run.status = "completed"
    run.finished_at = datetime.now(timezone.utc)
    run.summary_json = {"notification_title": note_title}
    db.commit()
    return {"run_id": str(run.id), "job_type": job_type, "status": run.status, "title": note_title, "body": note_body}


@router.get("/automation/history")
def list_automation_history(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    runs = db.scalars(
        select(AgentRun)
        .where(AgentRun.user_id == current_user.id)
        .order_by(AgentRun.started_at.desc())
        .limit(50)
    ).all()
    return {
        "runs": [
            {
                "id": str(r.id),
                "job_type": r.job_type,
                "provider": r.provider,
                "status": r.status,
                "latency_ms": r.latency_ms,
                "summary": r.summary_json,
                "started_at": r.started_at.isoformat(),
                "finished_at": r.finished_at.isoformat() if r.finished_at else None,
            }
            for r in runs
        ]
    }
