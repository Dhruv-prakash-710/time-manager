from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Optional


@dataclass
class ToolSpec:
    name: str
    description: str
    parameters_schema: Dict[str, Any]


@dataclass
class ToolExecutionTrace:
    name: str
    arguments: Dict[str, Any]
    result: Dict[str, Any]


@dataclass
class LLMGenerationResult:
    text: str
    provider: str
    model_name: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    tool_traces: List[ToolExecutionTrace] = field(default_factory=list)


class AIProviderError(Exception):
    pass


class LLMProvider(ABC):
    """Replaceable abstraction over LLM backends (Gemini, OpenAI, Anthropic, etc.)."""

    @abstractmethod
    def is_configured(self) -> bool:
        raise NotImplementedError

    @abstractmethod
    def generate_with_tools(
        self,
        system_instruction: str,
        history: List[Dict[str, str]],
        user_prompt: str,
        tools: List[ToolSpec],
        tool_executor: Callable[[str, Dict[str, Any]], Dict[str, Any]],
    ) -> LLMGenerationResult:
        raise NotImplementedError
