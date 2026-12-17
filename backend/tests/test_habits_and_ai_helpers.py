from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from tests.conftest import auth_headers, register_and_login


def test_habits_streaks_task_search_and_ai_breakdown(client: TestClient):
    auth = register_and_login(client, "student.habits@tempo.ai", name="Tasmiya Noor")
    h = auth_headers(auth["access_token"])

    # Onboarding as college student
    ob = client.post(
        "/api/v1/users/me/onboarding",
        headers=h,
        json={
            "display_name": "Tasmiya Noor",
            "lifestyle_role": "student",
            "daily_available_hours": 5.5,
            "preferred_time": "morning",
            "personal_goals": [{"title": "Ace Algorithms", "target_hours_per_week": 8}],
        },
    )
    assert ob.status_code == 200
    assert ob.json()["profile"]["lifestyle_role"] == "student"
    assert ob.json()["profile"]["daily_available_hours"] == 5.5

    # Create habit & toggle consecutive days for streak
    hab = client.post(
        "/api/v1/habits",
        headers=h,
        json={"title": "Review Lecture Notes", "frequency": "daily", "target_days_per_week": 7},
    )
    assert hab.status_code == 201
    hid = hab.json()["id"]

    today = datetime.now(timezone.utc).date()
    yesterday = today - timedelta(days=1)
    client.post(f"/api/v1/habits/{hid}/toggle?target_date={yesterday.isoformat()}", headers=h)
    tog_today = client.post(f"/api/v1/habits/{hid}/toggle?target_date={today.isoformat()}", headers=h)
    assert tog_today.status_code == 200
    assert tog_today.json()["completed_today"] is True
    assert tog_today.json()["current_streak"] == 2

    # Task search & sorting
    client.post("/api/v1/tasks", headers=h, json={"title": "Binary Search Lab", "priority": 1, "estimated_minutes": 60})
    client.post("/api/v1/tasks", headers=h, json={"title": "History Reading", "priority": 4, "estimated_minutes": 30})
    search_res = client.get("/api/v1/tasks?search=Binary", headers=h).json()
    assert len(search_res["items"]) == 1
    assert search_res["items"][0]["title"] == "Binary Search Lab"

    # AI Task Breakdown with confirmation
    bd = client.post(
        "/api/v1/ai/break-down-task",
        headers=h,
        json={"task_title": "Write Operating Systems Term Paper", "estimated_minutes": 180, "create_subtasks": True},
    )
    assert bd.status_code == 200
    assert len(bd.json()["steps"]) == 4
    assert len(bd.json()["created_task_ids"]) == 4

    # AI Schedule Suggestion requires confirmation
    sug = client.post("/api/v1/ai/suggest-schedule", headers=h, json={"plan_date": today.isoformat()})
    assert sug.status_code == 200
    assert sug.json()["requires_confirmation"] is True
    assert sug.json()["status"] == "pending"

    # Dashboard includes habit summary
    dash = client.get("/api/v1/dashboard/summary", headers=h).json()
    assert dash["habit_summary"]["total_habits"] == 1
    assert "weekly_productivity_series" in dash

    # Plan My Day -> proposes blocks without modifying schedule until confirmed
    plan_res = client.post("/api/v1/ai/plan-my-day", headers=h, json={"plan_date": today.isoformat()})
    assert plan_res.status_code == 200, plan_res.text
    proposal = plan_res.json()
    assert proposal["requires_confirmation"] is True
    assert len(proposal["blocks"]) >= 1

    before_plan = client.get(f"/api/v1/plans/{today.isoformat()}", headers=h).json()
    assert before_plan["items"] == []

    # Accept Plan My Day -> writes blocks to DailyPlan
    apply_res = client.post(
        "/api/v1/ai/plan-my-day/apply",
        headers=h,
        json={
            "plan_date": today.isoformat(),
            "recommendation_id": proposal["recommendation_id"],
            "blocks": proposal["blocks"],
        },
    )
    assert apply_res.status_code == 200
    assert apply_res.json()["added_blocks"] == len(proposal["blocks"])

    after_plan = client.get(f"/api/v1/plans/{today.isoformat()}", headers=h).json()
    assert len(after_plan["items"]) == len(proposal["blocks"])

    # AI Insights Summary returns prioritization, daily briefing, and weekly recap
    ins_sum = client.get("/api/v1/ai/insights-summary", headers=h)
    assert ins_sum.status_code == 200
    assert "daily_briefing" in ins_sum.json()
    assert "weekly_recap" in ins_sum.json()
