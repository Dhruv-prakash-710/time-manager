from __future__ import annotations

from typing import Any, Callable, Dict, List

from fastapi.testclient import TestClient

from app.services.ai.base import AIProviderError, LLMGenerationResult, LLMProvider, ToolSpec
from app.services.ai.advisor_service import run_advisor_turn
from app.models.user import User
from sqlalchemy import select
from tests.conftest import auth_headers, register_and_login


class FakeToolCallingProvider(LLMProvider):
    def is_configured(self) -> bool:
        return True

    def generate_with_tools(
        self,
        system_instruction: str,
        history: List[Dict[str, str]],
        user_prompt: str,
        tools: List[ToolSpec],
        tool_executor: Callable[[str, Dict[str, Any]], Dict[str, Any]],
    ) -> LLMGenerationResult:
        res = tool_executor("get_task_and_goal_status", {})
        return LLMGenerationResult(
            text=f"Verified open tasks count: {len(res['open_tasks'])}.",
            provider="fake-gemini",
            model_name="gemini-test",
            prompt_tokens=100,
            completion_tokens=20,
        )


class FailingProvider(LLMProvider):
    def is_configured(self) -> bool:
        return True

    def generate_with_tools(self, *args, **kwargs) -> LLMGenerationResult:
        raise AIProviderError("Simulated upstream 503 timeout")


def test_ai_advisor_fallback_and_provider_failure_handling(client: TestClient, db):
    auth = register_and_login(client, "advisor@tempo.ai")
    h = auth_headers(auth["access_token"])

    # Create task via chat command when Gemini key is absent (deterministic grounded fallback)
    cmd = client.post("/api/v1/ai/command", headers=h, json={"prompt": "Create task Audit weekly metrics"})
    assert cmd.status_code == 200, cmd.text
    assert "Audit weekly metrics" in cmd.json()["reply"]

    tasks = client.get("/api/v1/tasks", headers=h).json()["items"]
    assert any(t["title"] == "Audit weekly metrics" for t in tasks)

    # Direct provider injection test: tool calling + failure handling
    user = db.scalar(select(User).where(User.email == "advisor@tempo.ai"))
    assert user is not None
    ok_res = run_advisor_turn(db, user, "What are my tasks?", provider_override=FakeToolCallingProvider())
    assert "Verified open tasks count: 1" in ok_res["message"]["content"]

    import pytest
    from fastapi import HTTPException

    with pytest.raises(HTTPException) as exc_info:
        run_advisor_turn(db, user, "Fail test", provider_override=FailingProvider())
    assert exc_info.value.status_code == 502
