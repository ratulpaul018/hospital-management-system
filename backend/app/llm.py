"""One small interface over Claude, OpenAI and Ollama. Returns schema-checked JSON or None.

None always means "carry on without the model": callers must have a safe rule-based path.
"""
import json
import logging
import re
from functools import lru_cache

import anthropic
import openai

from .config import settings

log = logging.getLogger("hms.llm")
_PHONE = re.compile(r"(?:\+?\d[\s-]?){8,}\d|[০-৯]{9,}")
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")


def mask(text: str, names: list[str] = ()) -> str:
    text = _EMAIL.sub("[email]", _PHONE.sub("[number]", text))
    for name in names:
        for part in [name, *name.split()]:
            if len(part) > 2:
                text = re.sub(re.escape(part), "[name]", text, flags=re.I)
    return text


def provider() -> str:
    s = settings()
    if s.ai_provider == "anthropic" and s.anthropic_api_key:
        return "anthropic"
    if s.ai_provider == "openai" and s.openai_api_key and s.openai_model:
        return "openai"
    return "ollama" if s.ai_provider == "ollama" else "none"


@lru_cache
def _claude():
    return anthropic.Anthropic(api_key=settings().anthropic_api_key, timeout=30.0, max_retries=1)


@lru_cache
def _openai(kind: str):
    s = settings()
    if kind == "ollama":
        return openai.OpenAI(base_url=f"{s.ollama_url.rstrip('/')}/v1", api_key="ollama", timeout=60.0, max_retries=0)
    return openai.OpenAI(api_key=s.openai_api_key, timeout=30.0, max_retries=1)


def ask_json(system: str, user: str, schema: dict) -> dict | None:
    p, s = provider(), settings()
    if p == "none":
        return None
    try:
        if p == "anthropic":
            extra = {}
            if "haiku" not in s.anthropic_model:  # server-side refusal fallback is not offered for Haiku
                extra = {"betas": ["server-side-fallback-2026-07-01"], "fallbacks": "default"}
            r = _claude().beta.messages.create(
                model=s.anthropic_model, max_tokens=4000, system=system,
                messages=[{"role": "user", "content": user}],
                output_config={"effort": "low", "format": {"type": "json_schema", "schema": schema}}, **extra)
            if r.stop_reason != "end_turn":
                log.warning("no usable model output: %s", r.stop_reason)
                return None
            text = next(b.text for b in reversed(r.content) if b.type == "text")
        else:
            r = _openai(p).chat.completions.create(
                model=s.openai_model if p == "openai" else s.ollama_model,
                messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
                response_format={"type": "json_schema", "json_schema": {"name": "result", "strict": True, "schema": schema}})
            text = r.choices[0].message.content
        data = json.loads(text)
        return data if isinstance(data, dict) and all(k in data for k in schema["required"]) else None
    except (anthropic.APIError, openai.OpenAIError, ValueError, StopIteration, IndexError, TypeError) as ex:
        log.warning("model call failed (%s): %s", p, type(ex).__name__)
        return None


def embed_model() -> str | None:
    s = settings()
    if s.embedding_provider == "openai" and s.openai_api_key:
        return s.openai_embedding_model
    return s.ollama_embedding_model if s.embedding_provider == "ollama" else None


def embed(texts: list[str], query: bool = False) -> list[list[float]] | None:
    model = embed_model()
    if not model or not texts:
        return None
    kind = settings().embedding_provider
    kwargs = {"dimensions": 768} if kind == "openai" else {}
    if "nomic" in model:  # nomic models are trained with these task prefixes
        texts = [("search_query: " if query else "search_document: ") + t for t in texts]
    try:
        r = _openai(kind).embeddings.create(model=model, input=texts, encoding_format="float", **kwargs)
        out = [d.embedding for d in r.data]
        if any(len(v) != 768 for v in out):
            log.error("embedding model %s does not return 768 dimensions", model)
            return None
        return out
    except openai.OpenAIError as ex:
        log.warning("embedding failed: %s", type(ex).__name__)
        return None
