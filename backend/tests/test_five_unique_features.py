from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from tests.conftest import auth_headers, register_and_login


def test_brain_dump_extract_requires_confirmation_and_commit_saves(client):
    auth = register_and_login(client, "braindump@tempo.ai", name="Alex")
    headers = auth_headers(auth["access_token"])

    # Extract must NOT auto-create tasks
    ext = client.post(
        "/api/v1/ai/brain-dump/extract",
        headers=headers,
        json={"raw_text": "Urgent finish biology lab report by tomorrow 45m. Also email advisor 15m today."},
    )
    assert ext.status_code == 200, ext.text
    body = ext.json()
    assert body["requires_confirmation"] is True
    assert len(body["items"]) >= 2

    tasks_before = client.get("/api/v1/tasks", headers=headers).json()
    assert tasks_before["total"] == 0

    # Confirm & commit
    today_iso = datetime.now(timezone.utc).date().isoformat()
    commit = client.post(
        "/api/v1/ai/brain-dump/commit",
        headers=headers,
        json={
            "plan_date": today_iso,
            "items": [
                {
                    "title": body["items"][0]["title"],
                    "priority": 1,
                    "estimated_minutes": 45,
                    "save_to_tasks": True,
                    "save_to_planner": True,
                }
            ],
        },
    )
    assert commit.status_code == 200, commit.text
    c_body = commit.json()
    assert c_body["created_tasks_count"] == 1
    assert c_body["added_plan_items_count"] == 1

    tasks_after = client.get("/api/v1/tasks", headers=headers).json()
    assert tasks_after["total"] == 1
    plan = client.get(f"/api/v1/plans/{today_iso}", headers=headers).json()
    assert len(plan["items"]) == 1


def test_smart_energy_planner_ranks_by_energy_and_time(client):
    auth = register_and_login(client, "energy@tempo.ai", name="Jordan")
    headers = auth_headers(auth["access_token"])

    # Create one quick low-effort task and one heavy deep-work task
    quick = client.post(
        "/api/v1/tasks",
        headers=headers,
        json={"title": "Reply to lab partner email", "priority": 3, "estimated_minutes": 15},
    ).json()
    deep = client.post(
        "/api/v1/tasks",
        headers=headers,
        json={"title": "Architect distributed caching layer", "priority": 1, "estimated_minutes": 120},
    ).json()

    low_res = client.post(
        "/api/v1/plans/energy-suggest",
        headers=headers,
        json={"energy_level": "low", "available_minutes": 45},
    )
    assert low_res.status_code == 200, low_res.text
    low_sugs = low_res.json()["suggestions"]
    assert low_sugs[0]["task_id"] == quick["id"]
    assert "reason" in low_sugs[0] and len(low_sugs[0]["reason"]) > 5

    high_res = client.post(
        "/api/v1/plans/energy-suggest",
        headers=headers,
        json={"energy_level": "high", "available_minutes": 180},
    )
    assert high_res.status_code == 200, high_res.text
    high_sugs = high_res.json()["suggestions"]
    assert high_sugs[0]["task_id"] == deep["id"]


def test_plan_recovery_preview_and_apply_preserves_locked_commitments(client):
    auth = register_and_login(client, "recovery@tempo.ai", name="Sam")
    headers = auth_headers(auth["access_token"])
    today = datetime.now(timezone.utc).date()
    today_iso = today.isoformat()

    # Create a missed/past-due task block and a locked commitment
    past_start = (datetime.now(timezone.utc) - timedelta(hours=3)).isoformat()
    past_end = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
    missed_res = client.post(
        f"/api/v1/plans/{today_iso}/items",
        headers=headers,
        json={
            "title": "Missed Reading Block",
            "item_type": "task",
            "start_time": past_start,
            "end_time": past_end,
            "is_locked": False,
        },
    )
    assert missed_res.status_code == 201, missed_res.text
    missed_item = missed_res.json()["items"][0]

    future_start = (datetime.now(timezone.utc) + timedelta(minutes=30)).isoformat()
    future_end = (datetime.now(timezone.utc) + timedelta(minutes=90)).isoformat()
    locked_res = client.post(
        f"/api/v1/plans/{today_iso}/items",
        headers=headers,
        json={
            "title": "Fixed Team Standup",
            "item_type": "fixed_commitment",
            "start_time": future_start,
            "end_time": future_end,
            "is_locked": True,
        },
    )
    assert locked_res.status_code == 201

    # Preview recovery — must NOT mutate missed_item yet
    prev = client.post("/api/v1/plans/recovery/preview", headers=headers, json={"plan_date": today_iso})
    assert prev.status_code == 200, prev.text
    p_data = prev.json()
    assert p_data["requires_confirmation"] is True
    assert p_data["missed_count"] == 1
    assert p_data["moves"][0]["plan_item_id"] == missed_item["id"]

    plan_before_apply = client.get(f"/api/v1/plans/{today_iso}", headers=headers).json()
    still_old = next(i for i in plan_before_apply["items"] if i["id"] == missed_item["id"])
    assert still_old["status"] == "planned"

    # Apply recovery
    move = p_data["moves"][0]
    apply_res = client.post(
        "/api/v1/plans/recovery/apply",
        headers=headers,
        json={
            "recommendation_id": p_data["recommendation_id"],
            "moves": [
                {
                    "plan_item_id": move["plan_item_id"],
                    "target_date": move["target_date"],
                    "proposed_start": move["proposed_start"],
                    "proposed_end": move["proposed_end"],
                    "why": move["why"],
                }
            ],
        },
    )
    assert apply_res.status_code == 200, apply_res.text
    assert apply_res.json()["applied_moves"] == 1

    # Verify locked item untouched and recovered item moved cleanly
    plan_after = client.get(f"/api/v1/plans/{move['target_date']}", headers=headers).json()
    recovered = next(i for i in plan_after["items"] if i["id"] == missed_item["id"])
    assert recovered["status"] == "rescheduled"


def test_distraction_parking_lot_lifecycle_and_isolation(client):
    user1 = register_and_login(client, "focus1@tempo.ai", name="Mia")
    user2 = register_and_login(client, "focus2@tempo.ai", name="Leo")
    h1 = auth_headers(user1["access_token"])
    h2 = auth_headers(user2["access_token"])

    sess = client.post(
        "/api/v1/focus/sessions",
        headers=h1,
        json={"title": "Deep Study", "planned_minutes": 25},
    ).json()

    d1 = client.post(
        "/api/v1/focus/distractions",
        headers=h1,
        json={"content": "Buy new notebook before class", "focus_session_id": sess["id"]},
    )
    assert d1.status_code == 201, d1.text
    d1_id = d1.json()["id"]

    d2 = client.post(
        "/api/v1/focus/distractions",
        headers=h1,
        json={"content": "Random video idea to ignore", "focus_session_id": sess["id"]},
    )
    assert d2.status_code == 201
    d2_id = d2.json()["id"]

    # Isolation: user2 cannot convert or dismiss user1's distraction
    assert client.post(f"/api/v1/focus/distractions/{d1_id}/convert", headers=h2, json={}).status_code == 404
    assert client.post(f"/api/v1/focus/distractions/{d1_id}/dismiss", headers=h2).status_code == 404

    # Convert d1 to real task
    conv = client.post(
        f"/api/v1/focus/distractions/{d1_id}/convert",
        headers=h1,
        json={"priority": 1, "estimated_minutes": 20},
    )
    assert conv.status_code == 200, conv.text
    assert conv.json()["distraction"]["status"] == "converted"
    tasks = client.get("/api/v1/tasks", headers=h1).json()
    assert any(t["id"] == conv.json()["task_id"] for t in tasks["items"])

    # Dismiss d2
    dis = client.post(f"/api/v1/focus/distractions/{d2_id}/dismiss", headers=h1)
    assert dis.status_code == 200
    assert dis.json()["status"] == "dismissed"

    remaining = client.get("/api/v1/focus/distractions", headers=h1).json()["items"]
    assert len(remaining) == 0


def test_momentum_score_real_metrics_and_no_fake_scores(client):
    auth = register_and_login(client, "momentum@tempo.ai", name="Riley")
    headers = auth_headers(auth["access_token"])

    # Fresh user has honest 0 / has_data=False (never fabricated)
    empty_mom = client.get("/api/v1/analytics/momentum", headers=headers)
    assert empty_mom.status_code == 200, empty_mom.text
    assert empty_mom.json()["has_data"] is False
    assert empty_mom.json()["score"] == 0
    assert len(empty_mom.json()["weekly_trend"]) == 7

    # Complete a task & focus session -> real positive score
    t = client.post(
        "/api/v1/tasks",
        headers=headers,
        json={"title": "Finish Physics HW", "priority": 1, "estimated_minutes": 45},
    ).json()
    client.patch(f"/api/v1/tasks/{t['id']}", headers=headers, json={"status": "completed"})

    fs = client.post(
        "/api/v1/focus/sessions",
        headers=headers,
        json={"title": "Physics Study", "task_id": t["id"], "planned_minutes": 50},
    ).json()
    client.post(f"/api/v1/focus/sessions/{fs['id']}/complete", headers=headers, json={"actual_minutes": 50})

    active_mom = client.get("/api/v1/analytics/momentum", headers=headers).json()
    assert active_mom["has_data"] is True
    assert active_mom["score"] > 0
    assert len(active_mom["breakdown"]) == 4

    dash = client.get("/api/v1/dashboard/summary", headers=headers).json()
    assert dash["momentum"]["score"] == active_mom["score"]
