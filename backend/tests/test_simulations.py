from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from fastapi.testclient import TestClient

from tests.conftest import auth_headers, register_and_login


def test_digital_twin_what_if_predictions_and_life_replay(client: TestClient):
    auth = register_and_login(client, "twin@tempo.ai")
    h = auth_headers(auth["access_token"])

    client.post(
        "/api/v1/users/me/onboarding",
        headers=h,
        json={
            "display_name": "Twin Tester",
            "timezone": "UTC",
            "work_start_hour": 9,
            "work_end_hour": 17,
            "personal_goals": [{"title": "Ship Product", "target_hours_per_week": 20}],
            "fixed_commitments": [
                {"title": "Standup", "days": [0, 1, 2, 3, 4], "start_hour": 9, "start_minute": 0, "end_hour": 10, "end_minute": 0}
            ],
        },
    )

    # Digital Twin snapshot
    twin = client.get("/api/v1/simulations/digital-twin", headers=h).json()
    assert twin["working_hours"]["weekly_window_hours"] == 40.0
    assert twin["fixed_weekly_hours"] == 5.0
    assert twin["weekly_free_capacity_hours"] == 15.0

    # What-If Simulation: adding 4 hours every weekday (20h/wk) exceeds 15h free capacity -> deficit
    sim_res = client.post(
        "/api/v1/simulations",
        headers=h,
        json={"scenario_prompt": "What if I add 4 hours of learning every weekday?"},
    )
    assert sim_res.status_code == 201, sim_res.text
    sim = sim_res.json()
    assert sim["alternative"]["capacity_deficit_hours"] == 5.0
    assert len(sim["alternative"]["conflicts"]) >= 1

    # Save simulation as proposed plan
    save_res = client.post(f"/api/v1/simulations/{sim['id']}/save-plan", headers=h)
    assert save_res.status_code == 200
    assert save_res.json()["simulation"]["is_saved_plan"] is True

    # Predictions endpoint
    pred = client.get("/api/v1/simulations/predictions", headers=h).json()
    assert "disclaimer" in pred
    assert pred["model_status"]["active_engine"] == "statistical_baseline"

    # Life Replay with logged activity & focus session
    now = datetime.now(timezone.utc)
    start = now.replace(hour=11, minute=0, second=0, microsecond=0)
    end = start + timedelta(minutes=45)
    client.post(
        "/api/v1/activities",
        headers=h,
        json={"title": "Deep Coding", "start_time": start.isoformat(), "end_time": end.isoformat()},
    )
    replay = client.get(f"/api/v1/simulations/life-replay?target_date={now.date().isoformat()}", headers=h).json()
    assert replay["has_records"] is True
    assert replay["summary"]["actual_minutes"] == 45

    # Focus session & automation trigger
    fs = client.post("/api/v1/focus/sessions", headers=h, json={"title": "Focus Sprint", "planned_minutes": 25}).json()
    client.post(f"/api/v1/focus/sessions/{fs['id']}/interrupt", headers=h, json={"note": "Doorbell"})
    done = client.post(f"/api/v1/focus/sessions/{fs['id']}/complete", headers=h, json={"actual_minutes": 25}).json()
    assert done["status"] == "completed"
    assert done["interruption_count"] == 1

    auto = client.post("/api/v1/reports/automation/run?job_type=weekly_report", headers=h)
    assert auto.status_code == 200
    assert auto.json()["status"] == "completed"
