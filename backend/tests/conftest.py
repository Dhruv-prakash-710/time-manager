from __future__ import annotations

import os
from typing import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker

# Use an isolated SQLite test database by default unless TEST_DATABASE_URL is provided.
TEST_DB_URL = os.environ.get("TEST_DATABASE_URL", "sqlite:///./test_tempo.db")

os.environ["DATABASE_URL"] = TEST_DB_URL
os.environ["AUTH_MODE"] = "local"
os.environ["SECRET_KEY"] = "test-secret-key-at-least-32-chars-long"

from app.core.database import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402

connect_args = {"check_same_thread": False} if TEST_DB_URL.startswith("sqlite") else {}
test_engine = create_engine(TEST_DB_URL, connect_args=connect_args, future=True)

if TEST_DB_URL.startswith("sqlite"):
    @event.listens_for(test_engine, "connect")
    def _enable_fk(dbapi_connection, _):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine, future=True)


@pytest.fixture(autouse=True)
def setup_database() -> Generator[None, None, None]:
    Base.metadata.drop_all(bind=test_engine)
    Base.metadata.create_all(bind=test_engine)
    yield
    Base.metadata.drop_all(bind=test_engine)


@pytest.fixture()
def db() -> Generator[Session, None, None]:
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture()
def client(db: Session) -> Generator[TestClient, None, None]:
    def override_get_db() -> Generator[Session, None, None]:
        yield db

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def register_and_login(client: TestClient, email: str, password: str = "TempoPass123!", name: str = "User") -> dict:
    res = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": password, "display_name": name, "timezone": "America/New_York"},
    )
    assert res.status_code == 201, res.text
    return res.json()


def auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}
