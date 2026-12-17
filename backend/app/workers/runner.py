from __future__ import annotations

import logging
import time
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.logging import configure_logging
from app.models.life import Task
from app.models.system import AgentRun, Notification
from app.models.user import User
from app.services.routine_engine import analyze_user_routine

logger = logging.getLogger("tempo.worker")


def run_scheduled_cycle() -> None:
    """Executes enabled background automation jobs respecting user preferences."""
    db = SessionLocal()
    try:
        users = db.scalars(select(User).where(User.is_active.is_(True))).all()
        now = datetime.now(timezone.utc)
        for user in users:
            prefs = user.preferences
            if not prefs:
                continue
            if prefs.auto_routine_analysis:
                run = AgentRun(user_id=user.id, job_type="routine_analysis", provider="worker", status="running")
                db.add(run)
                db.flush()
                res = analyze_user_routine(db, user, period_days=30)
                run.status = "completed"
                run.finished_at = datetime.now(timezone.utc)
                run.summary_json = {"message": res["message"]}
                db.commit()
            if prefs.auto_deadline_reminders:
                soon = now + timedelta(hours=24)
                due = db.scalars(
                    select(Task).where(
                        Task.user_id == user.id,
                        Task.status.in_(["todo", "scheduled", "in_progress"]),
                        Task.deadline.is_not(None),
                        Task.deadline <= soon,
                    )
                ).all()
                if due:
                    db.add(
                        Notification(
                            user_id=user.id,
                            notification_type="deadline_reminder",
                            title=f"{len(due)} deadline(s) within 24h",
                            body=", ".join(t.title for t in due),
                        )
                    )
                    db.commit()
    except Exception as exc:
        logger.exception("Worker cycle failed: %s", exc)
    finally:
        db.close()


def main() -> None:
    settings = get_settings()
    configure_logging(debug=settings.debug)
    logger.info("TEMPO AI background worker started (redis=%s)", settings.redis_url)
    while True:
        run_scheduled_cycle()
        time.sleep(3600)


if __name__ == "__main__":
    main()
