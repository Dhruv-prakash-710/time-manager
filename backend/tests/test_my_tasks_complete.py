from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from tests.conftest import auth_headers, register_and_login


def test_complete_my_tasks_crud_search_sort_tags_and_dashboard_sync(client: TestClient):
    auth = register_and_login(client, "tasks.complete@tempo.ai", name="Jordan")
    h = auth_headers(auth["access_token"])

    # Standard categories include Study, Assignment, Project, Work, Personal, Meeting, Other
    cats = client.get("/api/v1/categories", headers=h).json()
    cat_names = {c["name"] for c in cats}
    for required in ("Study", "Assignment", "Project", "Work", "Personal", "Meeting", "Other"):
        assert required in cat_names
    study_cat = next(c for c in cats if c["name"] == "Study")

    # Empty/whitespace title rejected
    bad = client.post("/api/v1/tasks", headers=h, json={"title": "   ", "priority": 3, "estimated_minutes": 30})
    assert bad.status_code == 422

    # Create tasks with tags, initial status, and descriptions
    dl_soon = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
    t1 = client.post(
        "/api/v1/tasks",
        headers=h,
        json={
            "title": "Linear Algebra Midterm Prep",
            "description": "Review eigenvalues and diagonalization proofs",
            "category_id": study_cat["id"],
            "priority": 1,
            "status": "in_progress",
            "estimated_minutes": 90,
            "deadline": dl_soon,
            "tags": ["midterm", "math", "Midterm"],
        },
    )
    assert t1.status_code == 201, t1.text
    t1_data = t1.json()
    assert t1_data["status"] == "in_progress"
    assert t1_data["tags"] == ["midterm", "math"]
    assert "updated_at" in t1_data

    t2 = client.post(
        "/api/v1/tasks",
        headers=h,
        json={
            "title": "Alpha Design Brief",
            "description": "Outline project milestones",
            "priority": 4,
            "status": "todo",
            "estimated_minutes": 30,
        },
    ).json()

    # Search matches description as well as title
    desc_search = client.get("/api/v1/tasks?search=eigenvalues", headers=h).json()
    assert len(desc_search["items"]) == 1
    assert desc_search["items"][0]["id"] == t1_data["id"]

    # Alphabetical sorting
    alpha_sort = client.get("/api/v1/tasks?sort_by=title", headers=h).json()
    assert [x["title"] for x in alpha_sort["items"]] == ["Alpha Design Brief", "Linear Algebra Midterm Prep"]

    # Complete task -> verify completed_at & dashboard count updates
    comp = client.patch(f"/api/v1/tasks/{t1_data['id']}", headers=h, json={"status": "completed"})
    assert comp.status_code == 200
    assert comp.json()["completed_at"] is not None

    dash1 = client.get("/api/v1/dashboard/summary", headers=h).json()
    assert dash1["completed_tasks_count"] == 1
    assert dash1["pending_tasks_count"] == 1

    # Reopen completed task -> clears completed_at & updates dashboard pending count
    reopen = client.patch(f"/api/v1/tasks/{t1_data['id']}", headers=h, json={"status": "in_progress"})
    assert reopen.status_code == 200
    assert reopen.json()["completed_at"] is None

    dash2 = client.get("/api/v1/dashboard/summary", headers=h).json()
    assert dash2["completed_tasks_count"] == 0
    assert dash2["pending_tasks_count"] == 2

    # Delete task -> dashboard reflects removal
    del_res = client.delete(f"/api/v1/tasks/{t2['id']}", headers=h)
    assert del_res.status_code == 204
    dash3 = client.get("/api/v1/dashboard/summary", headers=h).json()
    assert dash3["pending_tasks_count"] == 1
