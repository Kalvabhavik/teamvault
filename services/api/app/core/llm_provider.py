"""Shared LiteLLM provider resolution supporting Groq, OpenAI, Gemini, and Anthropic."""

from __future__ import annotations

import os
from typing import Protocol

DEFAULT_GROQ_MODEL = "groq/llama-3.3-70b-versatile"
DEFAULT_GROQ_FAST_MODEL = "groq/llama-3.1-8b-instant"


class LLMSettingsProtocol(Protocol):
    environment: str
    litellm_model: str
    litellm_fast_model: str
    openai_api_key: str
    gemini_api_key: str
    anthropic_api_key: str
    groq_api_key: str


def has_llm_key(settings: LLMSettingsProtocol) -> bool:
    """Return True when at least one chat/completion provider key is configured."""
    if settings.environment == "test":
        return False
    return bool(
        settings.groq_api_key
        or settings.openai_api_key
        or settings.gemini_api_key
        or settings.anthropic_api_key
    )


def _sync_env_keys(settings: LLMSettingsProtocol) -> None:
    if settings.groq_api_key and not os.environ.get("GROQ_API_KEY"):
        os.environ["GROQ_API_KEY"] = settings.groq_api_key
    if settings.openai_api_key and not os.environ.get("OPENAI_API_KEY"):
        os.environ["OPENAI_API_KEY"] = settings.openai_api_key
    if settings.gemini_api_key and not os.environ.get("GEMINI_API_KEY"):
        os.environ["GEMINI_API_KEY"] = settings.gemini_api_key
    if settings.anthropic_api_key and not os.environ.get("ANTHROPIC_API_KEY"):
        os.environ["ANTHROPIC_API_KEY"] = settings.anthropic_api_key


def resolve_llm_model_and_key(
    settings: LLMSettingsProtocol, *, fast: bool = False
) -> tuple[str, str | None]:
    """Resolve effective LiteLLM model string and matching API key (preferring Groq if configured)."""
    _sync_env_keys(settings)
    model = (settings.litellm_fast_model if fast else settings.litellm_model).strip()
    lower = model.lower()

    if lower.startswith("groq/"):
        return model, (settings.groq_api_key or None)
    if lower.startswith("gemini/") or "gemini" in lower:
        if settings.gemini_api_key:
            return model, settings.gemini_api_key
    elif lower.startswith("anthropic/") or "claude" in lower:
        if settings.anthropic_api_key:
            return model, settings.anthropic_api_key
    elif settings.openai_api_key:
        return model, settings.openai_api_key

    # Auto-route to Groq when only GROQ_API_KEY is supplied and model defaulted to gpt-4o-mini
    if settings.groq_api_key:
        fallback_model = DEFAULT_GROQ_FAST_MODEL if fast else DEFAULT_GROQ_MODEL
        return fallback_model, settings.groq_api_key

    return model, None
