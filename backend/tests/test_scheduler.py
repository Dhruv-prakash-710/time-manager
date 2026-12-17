from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone

from fastapi.testclient import TestClient

from tests.conftest import auth_headers, register_and_login


def test_ortools_scheduler_and_conflict_detection(client: TestClient):
    auth = register_and_login(client, "planner@tempo.ai")
    h = auth_headers(auth["access_token"])

    # Onboarding with 9-17 working hours and 10:00-11:00 fixed commitment
    today = date.today()
    client.post(
        "/api/v1/users/me/onboarding",
        headers=h,
        json={
            "display_name": "Planner User",
            "timezone": "UTC",
            "work_start_hour": 9,
            "work_end_hour": 17,
            "fixed_commitments": [
                {"title": "Design Sync", "days": [0, 1, 2, 3, 4, 5, 6], "start_hour": 10, "start_minute": 0, "end_hour": 11, "end_minute": 0}
            ],
        },
    )

    t1 = client.post(
        "/api/v1/tasks",
        headers=h,
        json={"title": "Write Spec", "priority": 1, "estimated_minutes": 60, "preferred_time_window": "morning"},
    ).json()
    t2 = client.post(
        "/api/v1/tasks",
        headers=h,
        json={
            "title": "Build Prototype",
            "priority": 2,
            "estimated_minutes": 90,
            "depends_on_task_ids": [t1["id"]],
        },
    ).json()

    gen = client.post(
        "/api/v1/plans/generate",
        headers=h,
        json={"plan_date": today.isoformat(), "include_breaks": True, "respect_preferences": True},
    )
    assert gen.status_code == 200, gen.text
    plan = gen.json()["plan"]
    assert plan["conflicts"] == []
    titles = [i["title"] for i in plan["items"]]
    assert "Design Sync" in titles
    assert "Write Spec" in titles
    assert "Build Prototype" in titles

    # Verify dependency order: Write Spec ends before Build Prototype starts
    spec_item = next(i for i in plan["items"] if i["title"] == "Write Spec")
    proto_item = next(i for i in plan["items"] if i["title"] == "Build Prototype")
    assert spec_item["end_time"] <= proto_item["start_time"]

    # Add overlapping manual item -> conflict detection catches it
    overlap_start = datetime.combine(today, time(10, 30), tzinfo=timezone.utc)
    overlap_end = overlap_start + timedelta(minutes=45)
    conflict_res = client.post(
        f"/api/v1/plans/{today.isoformat()}/items",
        headers=h,
        json={
            "title": "Conflicting Call",
            "item_type": "fixed_commitment",
            "start_time": overlap_start.isoformat(),
            "end_time": overlap_end.isoformat(),
        },
    )
    assert conflict_res.status_code == 201
    assert len(conflict_res.json()["conflicts"]) >= 1

    # Adaptive reschedule proposal -> requires approval before applying
    prop_res = client.post(
        "/api/v1/plans/adaptive-reschedule",
        headers=h,
        json={"plan_date": today.isoformat(), "missed_item_id": spec_item["id"], "reason": "Morning overrun"},
    )
    assert prop_res.status_code == 200
    rec_id = prop_res.json()["id"]
    assert prop_res.json()["status"] == "pending"

    decide = client.post(f"/api/v1/plans/recommendations/{rec_id}/decide?approve=true", headers=h)
    assert decide.status_code == 200
    assert decide.json()["status"] == "approved"
