"""Seed realistic demo accounts into the configured TEMPO AI database.

Usage (from backend/):
    ./.venv/Scripts/python.exe seed_demo.py
"""
from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import select

from app.api.v1.auth import _seed_default_categories
from app.core.database import Base, SessionLocal, engine
from app.core.security import hash_password, provision_user_defaults
from app.models.life import Activity, Category, FocusSession, Goal, GoalMilestone, Habit, HabitCompletion, Task
from app.models.user import User
from app.services.routine_engine import analyze_user_routine
from app.services.scheduler_service import generate_schedule_with_ortools
from app.services.simulation_service import run_what_if_simulation


def _upsert_demo_user(
    db,
    email: str,
    password: str,
    display_name: str,
    role: str,
    timezone_str: str,
    work_start: int,
    work_end: int,
    commitments: list,
    goals_spec: list,
    activities_spec: list,
    tasks_spec: list,
) -> User:
    existing = db.scalar(select(User).where(User.email == email))
    if existing:
        print(f"[skip] {email} already exists.")
        return existing

    user = User(
        email=email,
        password_hash=hash_password(password),
        auth_provider="local",
        is_verified=True,
        last_login_at=datetime.now(timezone.utc),
    )
    db.add(user)
    db.flush()

    provision_user_defaults(db, user, display_name=display_name)
    _seed_default_categories(db, user.id)
    db.flush()
    db.refresh(user)
    if user.preferences:
        user.preferences.theme = "light"

    profile = user.profile
    assert profile is not None
    profile.display_name = display_name
    profile.lifestyle_role = role
    profile.timezone = timezone_str
    profile.work_start_hour = work_start
    profile.work_end_hour = work_end
    profile.planning_style = "balanced"
    profile.life_categories = ["Deep Work", "Learning", "Health & Fitness", "Personal & Life"]
    profile.fixed_commitments = commitments
    profile.onboarding_completed = True
    profile.onboarding_completed_at = datetime.now(timezone.utc)

    cats = {c.name: c for c in db.scalars(select(Category).where(Category.user_id == user.id)).all()}

    # Goals & milestones
    goal_map = {}
    for g_title, g_hours, ms_titles in goals_spec:
        goal = Goal(
            user_id=user.id,
            category_id=cats.get("Deep Work").id if "Deep Work" in cats else None,
            title=g_title,
            target_hours_per_week=g_hours,
            target_date=date.today() + timedelta(days=45),
            priority=1,
        )
        db.add(goal)
        db.flush()
        for idx, m_title in enumerate(ms_titles):
            db.add(
                GoalMilestone(
                    user_id=user.id,
                    goal_id=goal.id,
                    title=m_title,
                    is_completed=(idx == 0),
                    sort_order=idx,
                )
            )
        goal_map[g_title] = goal

    # Tasks
    created_tasks = []
    for t_title, g_key, cat_name, prio, est_mins, actual_mins, status, window, postpones in tasks_spec:
        task = Task(
            user_id=user.id,
            goal_id=goal_map[g_key].id if g_key in goal_map else None,
            category_id=cats[cat_name].id if cat_name in cats else None,
            title=t_title,
            priority=prio,
            estimated_minutes=est_mins,
            actual_minutes=actual_mins,
            status=status,
            preferred_time_window=window,
            postponement_count=postpones,
            deadline=datetime.now(timezone.utc) + timedelta(days=3) if status != "completed" else None,
        )
        db.add(task)
        created_tasks.append(task)
    db.flush()

    # Historical Activities across last 21 days
    now_utc = datetime.now(timezone.utc)
    today_utc = now_utc.date()
    for day_offset, hour, dur_mins, title, cat_name, mood, energy, status, interrupts in activities_spec:
        d = today_utc - timedelta(days=day_offset)
        st = datetime.combine(d, time(hour, 0), tzinfo=timezone.utc)
        en = st + timedelta(minutes=dur_mins)
        db.add(
            Activity(
                user_id=user.id,
                category_id=cats[cat_name].id if cat_name in cats else None,
                task_id=created_tasks[0].id if created_tasks and cat_name == "Deep Work" else None,
                title=title,
                start_time=st,
                end_time=en,
                duration_minutes=dur_mins,
                mood_score=mood,
                energy_score=energy,
                completion_status=status,
                interruption_count=interrupts,
                source="manual",
            )
        )

    # Focus session history
    db.add(
        FocusSession(
            user_id=user.id,
            task_id=created_tasks[0].id if created_tasks else None,
            category_id=cats["Deep Work"].id if "Deep Work" in cats else None,
            title="Core Architecture Sprint",
            planned_minutes=45,
            actual_minutes=48,
            break_minutes=10,
            interruption_count=1,
            interruption_notes=[{"timestamp": now_utc.isoformat(), "note": "Quick Slack check"}],
            status="completed",
            started_at=now_utc - timedelta(hours=3),
            ended_at=now_utc - timedelta(hours=2, minutes=12),
        )
    )

    # Habits & recent completions
    habit_titles = (
        ["30m Deep Reading", "Evening Review", "Morning Workout"]
        if role != "student"
        else ["Review Lecture Notes", "Practice Coding Problems", "Evening Run"]
    )
    for idx, h_title in enumerate(habit_titles):
        hab = Habit(
            user_id=user.id,
            title=h_title,
            frequency="daily",
            target_days_per_week=7,
            color="#6366F1" if idx == 0 else "#10B981",
        )
        db.add(hab)
        db.flush()
        for offset in range(1, 6 - idx):
            db.add(HabitCompletion(user_id=user.id, habit_id=hab.id, completed_date=today_utc - timedelta(days=offset)))

    db.commit()
    db.refresh(user)

    # Run real deterministic engines on the seeded data
    analyze_user_routine(db, user, period_days=30)
    generate_schedule_with_ortools(db, user, today_utc, include_breaks=True, respect_preferences=True)
    run_what_if_simulation(db, user, "What if I add two hours of learning every weekday?")

    print(f"[created] {email} / {password}")
    return user


def main() -> None:
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        # Demo Account 1: Tech Founder / Builder
        founder_activities = [
            (20, 9, 90, "Deep Architecture Work", "Deep Work", 5, 5, "completed", 0),
            (19, 9, 85, "Deep Architecture Work", "Deep Work", 4, 5, "completed", 1),
            (17, 9, 95, "Deep Architecture Work", "Deep Work", 5, 4, "completed", 0),
            (15, 14, 60, "Systems Reading", "Learning", 4, 4, "completed", 0),
            (12, 14, 55, "Systems Reading", "Learning", 4, 4, "completed", 1),
            (10, 17, 45, "Strength & Conditioning", "Health & Fitness", 5, 4, "completed", 0),
            (7, 11, 90, "Deep Architecture Work", "Deep Work", 4, 4, "completed", 1),
            (5, 11, 80, "Deep Architecture Work", "Deep Work", 3, 3, "partial", 2),
            (3, 12, 75, "Deep Architecture Work", "Deep Work", 4, 4, "completed", 1),
            (2, 15, 50, "Systems Reading", "Learning", 4, 3, "completed", 1),
            (1, 17, 45, "Strength & Conditioning", "Health & Fitness", 5, 5, "completed", 0),
            (0, 9, 60, "Product Roadmap & Specs", "Deep Work", 5, 5, "completed", 0),
        ]
        _upsert_demo_user(
            db=db,
            email="demo@tempo.ai",
            password="TempoDemo123!",
            display_name="Alex Mercer",
            role="professional",
            timezone_str="UTC",
            work_start=9,
            work_end=18,
            commitments=[
                {
                    "title": "Team Daily Standup",
                    "days": [0, 1, 2, 3, 4],
                    "start_hour": 10,
                    "start_minute": 0,
                    "end_hour": 10,
                    "end_minute": 30,
                }
            ],
            goals_spec=[
                ("Ship TEMPO Beta v1.0", 12.0, ["Finalize API contracts", "Complete user onboarding tests"]),
                ("AI Systems Mastery", 5.0, ["Benchmark OR-Tools scheduling", "Evaluate Gemini tool calling"]),
            ],
            activities_spec=founder_activities,
            tasks_spec=[
                ("Finalize API contracts", "Ship TEMPO Beta v1.0", "Deep Work", 1, 60, 75, "completed", "morning", 0),
                ("Design Onboarding Telemetry", "Ship TEMPO Beta v1.0", "Deep Work", 1, 90, 0, "todo", "morning", 0),
                ("Prepare Investor Demo Deck", "Ship TEMPO Beta v1.0", "Meetings & Comms", 2, 60, 0, "todo", "afternoon", 2),
                ("Review PostgreSQL RLS Policies", "AI Systems Mastery", "Learning", 2, 45, 0, "todo", "afternoon", 0),
            ],
        )

        # Demo Account 2: Graduate Student
        student_activities = [
            (14, 8, 60, "ML Lecture Review", "Learning", 4, 5, "completed", 0),
            (11, 8, 65, "ML Lecture Review", "Learning", 4, 4, "completed", 0),
            (8, 9, 55, "ML Lecture Review", "Learning", 5, 4, "completed", 1),
            (4, 15, 90, "Thesis Experimentation", "Deep Work", 4, 4, "completed", 1),
            (2, 16, 80, "Thesis Experimentation", "Deep Work", 3, 3, "partial", 2),
            (1, 18, 40, "Evening Run", "Health & Fitness", 5, 5, "completed", 0),
        ]
        _upsert_demo_user(
            db=db,
            email="student@tempo.ai",
            password="TempoDemo123!",
            display_name="Tasmiya Noor",
            role="student",
            timezone_str="UTC",
            work_start=8,
            work_end=17,
            commitments=[
                {
                    "title": "Research Lab Seminar",
                    "days": [1, 3],
                    "start_hour": 13,
                    "start_minute": 0,
                    "end_hour": 14,
                    "end_minute": 30,
                }
            ],
            goals_spec=[
                ("Complete MSc Thesis Draft", 15.0, ["Literature survey", "Run ablation benchmarks"]),
            ],
            activities_spec=student_activities,
            tasks_spec=[
                ("Literature survey", "Complete MSc Thesis Draft", "Learning", 1, 60, 65, "completed", "morning", 0),
                ("Run ablation benchmarks", "Complete MSc Thesis Draft", "Deep Work", 1, 90, 0, "todo", "morning", 0),
                ("Write methodology section", "Complete MSc Thesis Draft", "Deep Work", 2, 60, 0, "todo", "afternoon", 1),
            ],
        )
    finally:
        db.close()


if __name__ == "__main__":
    main()
