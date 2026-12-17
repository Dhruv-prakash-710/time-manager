from __future__ import annotations

from fastapi.testclient import TestClient

from tests.conftest import auth_headers, register_and_login


def test_register_login_me_and_onboarding(client: TestClient):
    auth = register_and_login(client, "alice@tempo.ai", name="Alice")
    assert auth["access_token"]
    assert auth["onboarding_completed"] is False

    headers = auth_headers(auth["access_token"])

    # Fetch profile before onboarding
    me_res = client.get("/api/v1/users/me", headers=headers)
    assert me_res.status_code == 200
    assert me_res.json()["profile"]["display_name"] == "Alice"
    assert me_res.json()["profile"]["onboarding_completed"] is False

    # Complete onboarding
    onboard_res = client.post(
        "/api/v1/users/me/onboarding",
        headers=headers,
        json={
            "display_name": "Alice Vance",
            "timezone": "America/Los_Angeles",
            "lifestyle_role": "entrepreneur",
            "life_categories": ["Deep Work", "Product Strategy", "Health"],
            "personal_goals": [{"title": "Launch Beta", "target_hours_per_week": 12}],
            "work_start_hour": 8,
            "work_end_hour": 18,
            "fixed_commitments": [
                {"title": "Morning Standup", "days": [0, 1, 2, 3, 4], "start_hour": 9, "start_minute": 0, "end_hour": 9, "end_minute": 30}
            ],
            "planning_style": "structured",
            "custom_categories": [{"name": "Product Strategy", "color": "#38BDF8", "icon": "compass", "kind": "work"}],
        },
    )
    assert onboard_res.status_code == 200, onboard_res.text
    data = onboard_res.json()
    assert data["profile"]["onboarding_completed"] is True
    assert data["profile"]["display_name"] == "Alice Vance"
    assert data["profile"]["timezone"] == "America/Los_Angeles"

    # Categories include default + custom
    cats_res = client.get("/api/v1/categories", headers=headers)
    assert cats_res.status_code == 200
    cat_names = [c["name"] for c in cats_res.json()]
    assert "Product Strategy" in cat_names
    assert "Deep Work" in cat_names


def test_login_invalid_credentials_rejected(client: TestClient):
    register_and_login(client, "bob@tempo.ai")
    bad = client.post("/api/v1/auth/login", json={"email": "bob@tempo.ai", "password": "WrongPassword!"})
    assert bad.status_code == 401


def test_user_data_isolation_categories(client: TestClient):
    alice = register_and_login(client, "alice2@tempo.ai")
    bob = register_and_login(client, "bob2@tempo.ai")

    create_res = client.post(
        "/api/v1/categories",
        headers=auth_headers(alice["access_token"]),
        json={"name": "Alice Secret", "color": "#10B981", "icon": "lock", "kind": "personal"},
    )
    assert create_res.status_code == 201
    cat_id = create_res.json()["id"]

    # Bob cannot see or delete Alice's category
    bob_cats = client.get("/api/v1/categories", headers=auth_headers(bob["access_token"])).json()
    assert all(c["id"] != cat_id for c in bob_cats)

    del_res = client.delete(f"/api/v1/categories/{cat_id}", headers=auth_headers(bob["access_token"]))
    assert del_res.status_code == 404


def test_unauthenticated_access_blocked(client: TestClient):
    assert client.get("/api/v1/users/me").status_code == 401
    assert client.get("/api/v1/categories").status_code == 401
