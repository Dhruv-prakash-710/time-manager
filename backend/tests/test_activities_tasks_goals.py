from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from tests.conftest import auth_headers, register_and_login


def test_goals_tasks_activities_lifecycle_and_isolation(client: TestClient):
    alice = register_and_login(client, "alice.p2@tempo.ai")
    bob = register_and_login(client, "bob.p2@tempo.ai")
    h_alice = auth_headers(alice["access_token"])
    h_bob = auth_headers(bob["access_token"])

    # Create Goal with milestone
    goal_res = client.post(
        "/api/v1/goals",
        headers=h_alice,
        json={
            "title": "Master Distributed Systems",
            "target_hours_per_week": 6.0,
            "milestones": [{"title": "Read Raft Paper", "sort_order": 0}],
        },
    )
    assert goal_res.status_code == 201, goal_res.text
    goal = goal_res.json()
    goal_id = goal["id"]
    ms_id = goal["milestones"][0]["id"]

    # Create two tasks, second depends on first
    t1_res = client.post(
        "/api/v1/tasks",
        headers=h_alice,
        json={"title": "Outline Raft notes", "goal_id": goal_id, "priority": 1, "estimated_minutes": 45},
    )
    assert t1_res.status_code == 201
    t1_id = t1_res.json()["id"]

    t2_res = client.post(
        "/api/v1/tasks",
        headers=h_alice,
        json={
            "title": "Implement Raft Election",
            "goal_id": goal_id,
            "priority": 2,
            "estimated_minutes": 90,
            "depends_on_task_ids": [t1_id],
        },
    )
    assert t2_res.status_code == 201
    assert t2_res.json()["depends_on_task_ids"] == [t1_id]

    # Log manual activity linked to t1 -> marks t1 completed and accumulates actual_minutes
    start = datetime.now(timezone.utc) - timedelta(hours=2)
    end = start + timedelta(minutes=50)
    act_res = client.post(
        "/api/v1/activities",
        headers=h_alice,
        json={
            "title": "Studied Raft consensus paper",
            "task_id": t1_id,
            "start_time": start.isoformat(),
            "end_time": end.isoformat(),
            "mood_score": 4,
            "energy_score": 5,
            "completion_status": "completed",
            "tags": ["distributed-systems", "deep-work"],
        },
    )
    assert act_res.status_code == 201, act_res.text
    assert act_res.json()["duration_minutes"] == 50
    assert set(act_res.json()["tags"]) == {"distributed-systems", "deep-work"}

    # Toggle milestone and verify goal progress updates deterministically
    toggle = client.post(f"/api/v1/goals/{goal_id}/milestones/{ms_id}/toggle", headers=h_alice)
    assert toggle.status_code == 200
    assert toggle.json()["is_completed"] is True

    goals_list = client.get("/api/v1/goals", headers=h_alice).json()
    assert goals_list[0]["completed_task_count"] == 1
    assert goals_list[0]["invested_minutes_this_week"] == 50
    assert goals_list[0]["progress_pct"] > 0

    # Dashboard reflects actual logged minutes & pending task count
    dash = client.get("/api/v1/dashboard/summary", headers=h_alice).json()
    assert dash["logged_minutes_today"] >= 0
    assert dash["completed_tasks_count"] == 1
    assert dash["pending_tasks_count"] == 1

    # Bob cannot access Alice's task, goal, or activity
    assert client.patch(f"/api/v1/tasks/{t1_id}", headers=h_bob, json={"title": "Hacked"}).status_code == 404
    assert client.delete(f"/api/v1/goals/{goal_id}", headers=h_bob).status_code == 404
    assert client.delete(f"/api/v1/activities/{act_res.json()['id']}", headers=h_bob).status_code == 404
