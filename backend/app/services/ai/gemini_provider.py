from __future__ import annotations

from typing import Any, Callable, Dict, List

from google import genai
from google.genai import types

from app.core.config import get_settings
from app.services.ai.base import AIProviderError, LLMGenerationResult, LLMProvider, ToolExecutionTrace, ToolSpec


class GeminiProvider(LLMProvider):
    """Google Gemini implementation using the official google-genai SDK."""

    def __init__(self) -> None:
        self._settings = get_settings()

    def is_configured(self) -> bool:
        return bool(self._settings.gemini_api_key and self._settings.gemini_api_key.strip())

    def generate_with_tools(
        self,
        system_instruction: str,
        history: List[Dict[str, str]],
        user_prompt: str,
        tools: List[ToolSpec],
        tool_executor: Callable[[str, Dict[str, Any]], Dict[str, Any]],
    ) -> LLMGenerationResult:
        if not self.is_configured():
            raise AIProviderError("GEMINI_API_KEY is not configured on the backend.")

        try:
            client = genai.Client(api_key=self._settings.gemini_api_key)
            declarations = [
                types.FunctionDeclaration(
                    name=t.name,
                    description=t.description,
                    parameters=t.parameters_schema,
                )
                for t in tools
            ]
            gemini_tools = [types.Tool(function_declarations=declarations)] if declarations else None

            contents: List[types.Content] = []
            for msg in history[-10:]:
                role = "model" if msg["role"] == "assistant" else "user"
                contents.append(types.Content(role=role, parts=[types.Part.from_text(text=msg["content"])]))
            contents.append(types.Content(role="user", parts=[types.Part.from_text(text=user_prompt)]))

            config = types.GenerateContentConfig(
                system_instruction=system_instruction,
                tools=gemini_tools,
                temperature=0.2,
            )

            total_prompt_tokens = 0
            total_completion_tokens = 0
            traces: List[ToolExecutionTrace] = []

            for _ in range(4):
                response = client.models.generate_content(
                    model=self._settings.gemini_model,
                    contents=contents,
                    config=config,
                )
                if response.usage_metadata:
                    total_prompt_tokens += int(response.usage_metadata.prompt_token_count or 0)
                    total_completion_tokens += int(response.usage_metadata.candidates_token_count or 0)

                function_calls = response.function_calls or []
                if not function_calls:
                    return LLMGenerationResult(
                        text=response.text or "No response generated.",
                        provider="gemini",
                        model_name=self._settings.gemini_model,
                        prompt_tokens=total_prompt_tokens,
                        completion_tokens=total_completion_tokens,
                        tool_traces=traces,
                    )

                if response.candidates and response.candidates[0].content:
                    contents.append(response.candidates[0].content)

                response_parts: List[types.Part] = []
                for fc in function_calls:
                    args = dict(fc.args or {})
                    result = tool_executor(fc.name, args)
                    traces.append(ToolExecutionTrace(name=fc.name, arguments=args, result=result))
                    response_parts.append(
                        types.Part.from_function_response(name=fc.name, response={"result": result})
                    )
                contents.append(types.Content(role="user", parts=response_parts))

            return LLMGenerationResult(
                text="Completed tool inspection, but reached tool-call step limit.",
                provider="gemini",
                model_name=self._settings.gemini_model,
                prompt_tokens=total_prompt_tokens,
                completion_tokens=total_completion_tokens,
                tool_traces=traces,
            )
        except Exception as exc:
            raise AIProviderError(f"Gemini API error: {exc}") from exc
