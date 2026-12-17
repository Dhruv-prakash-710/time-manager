from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from tests.conftest import auth_headers, register_and_login


def test_routine_insufficient_data_guard(client: TestClient):
    auth = register_and_login(client, "empty.routine@tempo.ai")
    h = auth_headers(auth["access_token"])

    res = client.post("/api/v1/routine/analyze?period_days=30", headers=h)
    assert res.status_code == 200
    data = res.json()
    assert data["sufficient_data"] is False
    assert data["patterns"] == []


def test_routine_pattern_detection_drift_and_dismissal(client: TestClient):
    auth = register_and_login(client, "routine.user@tempo.ai")
    h = auth_headers(auth["access_token"])

    now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
    # Earlier 3 activities at 09:00 UTC, recent 3 activities at 15:00 UTC -> triggers recurring + drift
    for idx in range(3):
        s = (now - timedelta(days=20 - idx)).replace(hour=9)
        e = s + timedelta(minutes=60)
        client.post(
            "/api/v1/activities",
            headers=h,
            json={
                "title": "Deep Architecture Work",
                "start_time": s.isoformat(),
                "end_time": e.isoformat(),
                "mood_score": 4,
                "energy_score": 5,
                "completion_status": "completed",
            },
        )
    for idx in range(3):
        s = (now - timedelta(days=3 - idx)).replace(hour=15)
        e = s + timedelta(minutes=75)
        client.post(
            "/api/v1/activities",
            headers=h,
            json={
                "title": "Deep Architecture Work",
                "start_time": s.isoformat(),
                "end_time": e.isoformat(),
                "mood_score": 3,
                "energy_score": 3,
                "completion_status": "completed",
            },
        )

    res = client.post("/api/v1/routine/analyze?period_days=30", headers=h)
    assert res.status_code == 200
    body = res.json()
    assert body["sufficient_data"] is True
    assert body["routine_consistency_score"] > 0
    pattern_types = {p["pattern_type"] for p in body["patterns"]}
    assert "recurring_activity" in pattern_types
    assert "routine_drift" in pattern_types

    # Verify each pattern carries sample_size, confidence, and observations
    recurring = next(p for p in body["patterns"] if p["pattern_type"] == "recurring_activity")
    assert recurring["sample_size"] == 6
    assert 0.35 <= recurring["confidence"] <= 0.98
    assert len(recurring["observations"]) >= 1

    # Dismissing a pattern prevents re-appearing on next run
    fb = client.post(
        f"/api/v1/routine/patterns/{recurring['id']}/feedback",
        headers=h,
        json={"action": "dismiss", "correction_note": "Temporary sprint schedule"},
    )
    assert fb.status_code == 200
    assert fb.json()["status"] == "dismissed"

    res2 = client.post("/api/v1/routine/analyze?period_days=30", headers=h)
    assert all(p["title"] != recurring["title"] for p in res2.json()["patterns"])
