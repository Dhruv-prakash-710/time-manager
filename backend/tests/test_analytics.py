from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from tests.conftest import auth_headers, register_and_login


def test_analytics_metrics_formulas_and_filters(client: TestClient):
    auth = register_and_login(client, "analytics@tempo.ai")
    h = auth_headers(auth["access_token"])

    # Empty state check
    empty = client.get("/api/v1/analytics/overview", headers=h).json()
    assert empty["sufficient_data"] is False
    assert empty["summary"]["total_logged_minutes"] == 0

    cats = client.get("/api/v1/categories", headers=h).json()
    cat_a = cats[0]["id"]
    cat_b = cats[1]["id"]

    t_res = client.post(
        "/api/v1/tasks",
        headers=h,
        json={"title": "Calibrated Task", "category_id": cat_a, "estimated_minutes": 60},
    ).json()

    now = datetime.now(timezone.utc)
    # 90m activity on cat_a with 2 interruptions
    client.post(
        "/api/v1/activities",
        headers=h,
        json={
            "title": "Build Engine",
            "category_id": cat_a,
            "task_id": t_res["id"],
            "start_time": (now - timedelta(hours=4)).isoformat(),
            "end_time": (now - timedelta(hours=2, minutes=30)).isoformat(),
            "completion_status": "completed",
            "interruption_count": 2,
        },
    )
    # 30m partial activity on cat_b -> context switch + leakage
    client.post(
        "/api/v1/activities",
        headers=h,
        json={
            "title": "Ad-hoc Admin",
            "category_id": cat_b,
            "start_time": (now - timedelta(hours=2)).isoformat(),
            "end_time": (now - timedelta(hours=1, minutes=30)).isoformat(),
            "completion_status": "partial",
            "interruption_count": 1,
        },
    )

    overview = client.get("/api/v1/analytics/overview", headers=h).json()
    assert overview["sufficient_data"] is True
    assert overview["summary"]["total_logged_minutes"] == 120
    assert overview["summary"]["total_interruptions"] == 3
    assert overview["summary"]["avg_daily_context_switches"] == 1.0
    assert overview["summary"]["estimation_accuracy_pct"] == 50.0  # |90-60|/60 = 0.5 -> 50%
    assert overview["summary"]["time_leakage_minutes"] >= 30

    # Category filter
    filtered = client.get(f"/api/v1/analytics/overview?category_id={cat_a}", headers=h).json()
    assert filtered["summary"]["total_logged_minutes"] == 90
