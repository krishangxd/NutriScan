"""
High-concurrency Groq (OpenAI-compatible) REST client for NutriScan's Python backend.
Defaults to https://api.groq.com/openai/v1/chat/completions (configurable via
AI_BASE_URL or GROQ_BASE_URL) using pooled HTTPS keep-alive connections,
exponential backoff retries, multimodal vision routing, and automatic model fallback.
"""

from __future__ import annotations

import http.client
import ipaddress
import json
import os
import queue
import random
import re
import ssl
import threading
import time
from typing import Any
from urllib.parse import urlparse

DEFAULT_AI_BASE_URL = "https://api.groq.com/openai/v1/chat/completions"
NUTRISCAN_AI_MODEL = (os.environ.get("AI_MODEL") or "llama-3.3-70b-versatile").strip()
NUTRISCAN_VISION_MODEL = (
    os.environ.get("AI_VISION_MODEL") or "qwen/qwen3.8-27b"
).strip()
NUTRISCAN_FALLBACK_MODEL = (
    os.environ.get("AI_FALLBACK_MODEL") or "llama-3.1-8b-instant"
).strip()
NUTRISCAN_VISION_FALLBACK_MODEL = (
    os.environ.get("AI_VISION_FALLBACK_MODEL")
    or "meta-llama/llama-4-scout-17b-16e-instruct"
).strip()
USER_AGENT = "NutriScan-Python/1.0 (Groq-OpenAI-Compatible)"
POOL_MAX_SIZE = max(16, min(512, int(os.environ.get("PYTHON_MAX_CONCURRENCY", "128"))))

_PLACEHOLDER_KEYS = {
    "MY_GEMINI_API_KEY",
    "MY_GROQ_API_KEY",
    "MY_API_KEY",
    "YOUR_API_KEY",
    "REPLACE_ME",
}


class GeminiServiceError(Exception):
    def __init__(self, message: str, status_code: int = 500, retryable: bool = False):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.retryable = retryable


def _validate_base_url(raw_url: str) -> tuple[str, str, int, str]:
    """Validate AI endpoint URL and block loopback/private/link-local targets (SSRF defense)."""
    cleaned = (raw_url or DEFAULT_AI_BASE_URL).strip().rstrip("/")
    parsed = urlparse(cleaned)
    scheme = (parsed.scheme or "").lower()
    if scheme != "https":
        raise GeminiServiceError(
            "AI_BASE_URL must use https://.",
            status_code=500,
            retryable=False,
        )
    host = (parsed.hostname or "").strip().lower()
    if not host or host in ("localhost", "ip6-localhost", "metadata.google.internal"):
        raise GeminiServiceError(
            "AI_BASE_URL host is not permitted.",
            status_code=500,
            retryable=False,
        )
    try:
        ip = ipaddress.ip_address(host)
        if (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_unspecified
        ):
            raise GeminiServiceError(
                "AI_BASE_URL cannot point to a private or loopback IP address.",
                status_code=500,
                retryable=False,
            )
    except ValueError:
        # Hostname (not an IP literal) — allowed
        pass

    port = parsed.port or 443
    path = parsed.path.rstrip("/")
    if not path.endswith("/chat/completions"):
        path = f"{path}/chat/completions"
    return scheme, host, port, path


def _pick_groq_model(env_name: str, default_value: str) -> str:
    val = (os.environ.get(env_name) or "").strip()
    # Ignore leftover APInex-only model aliases (e.g. free/gemini-4-hydrogen)
    if not val or val.startswith("free/"):
        return default_value
    return val


def get_ai_base_url() -> str:
    for env_name in ("GROQ_BASE_URL", "AI_BASE_URL"):
        candidate = (os.environ.get(env_name) or "").strip().rstrip("/")
        if candidate and "apinex.bond" not in candidate.lower():
            return candidate
    return DEFAULT_AI_BASE_URL


def _resolve_api_key_raw() -> str:
    for env_name in ("GROQ_API_KEY", "AI_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY"):
        candidate = (os.environ.get(env_name) or "").strip()
        if (
            candidate
            and candidate not in _PLACEHOLDER_KEYS
            and not candidate.startswith("sk-apx")
        ):
            return candidate
    return ""


def is_ai_key_configured() -> bool:
    return bool(_resolve_api_key_raw())


def _get_api_key() -> str:
    api_key = _resolve_api_key_raw()
    if not api_key:
        raise GeminiServiceError(
            "Groq API key is not configured (or only an old APInex key is set). Please add GROQ_API_KEY in Settings > Secrets or Render/Vercel Environment Variables.",
            status_code=500,
            retryable=False,
        )
    return api_key


class _HTTPSConnectionPool:
    """Thread-safe pool of reusable TLS connections keyed by host:port."""

    def __init__(self, maxsize: int = 128, timeout: float = 55.0):
        self._maxsize = maxsize
        self._timeout = timeout
        self._ssl_context = ssl.create_default_context()
        self._lock = threading.Lock()
        self._pools: dict[tuple[str, int], queue.LifoQueue[http.client.HTTPSConnection]] = {}

    def _bucket(self, host: str, port: int) -> queue.LifoQueue[http.client.HTTPSConnection]:
        key = (host, port)
        with self._lock:
            pool = self._pools.get(key)
            if pool is None:
                pool = queue.LifoQueue(maxsize=self._maxsize)
                self._pools[key] = pool
            return pool

    def acquire(self, host: str, port: int) -> http.client.HTTPSConnection:
        pool = self._bucket(host, port)
        try:
            conn = pool.get_nowait()
            if conn.sock is not None:
                return conn
        except queue.Empty:
            pass
        return http.client.HTTPSConnection(
            host, port=port, timeout=self._timeout, context=self._ssl_context
        )

    def release(self, host: str, port: int, conn: http.client.HTTPSConnection) -> None:
        pool = self._bucket(host, port)
        try:
            pool.put_nowait(conn)
        except queue.Full:
            try:
                conn.close()
            except Exception:
                pass

    def discard(self, conn: http.client.HTTPSConnection) -> None:
        try:
            conn.close()
        except Exception:
            pass


_CONNECTION_POOL = _HTTPSConnectionPool(maxsize=POOL_MAX_SIZE, timeout=55.0)


def _normalize_schema(node: Any) -> Any:
    """Convert uppercase schema types (OBJECT/ARRAY/STRING/...) to standard JSON Schema."""
    if isinstance(node, dict):
        out: dict[str, Any] = {}
        for k, v in node.items():
            if k == "type" and isinstance(v, str):
                out[k] = v.lower()
            else:
                out[k] = _normalize_schema(v)
        return out
    if isinstance(node, list):
        return [_normalize_schema(item) for item in node]
    return node


def _convert_parts_to_openai_content(
    parts: list[dict[str, Any]],
) -> tuple[bool, str | list[dict[str, Any]]]:
    has_image = any(isinstance(p, dict) and "inlineData" in p for p in parts)
    if not has_image:
        texts = [
            str(p.get("text", "")).strip()
            for p in parts
            if isinstance(p, dict) and p.get("text")
        ]
        return False, "\n\n".join(texts)

    content_blocks: list[dict[str, Any]] = []
    for part in parts:
        if not isinstance(part, dict):
            continue
        inline = part.get("inlineData")
        if isinstance(inline, dict) and inline.get("data"):
            mime = str(inline.get("mimeType") or "image/jpeg").strip()
            data = str(inline["data"]).strip()
            content_blocks.append(
                {
                    "type": "image_url",
                    "image_url": {"url": f"data:{mime};base64,{data}"},
                }
            )
        elif part.get("text"):
            content_blocks.append({"type": "text", "text": str(part["text"])})
    return True, content_blocks


def _parse_error_payload(raw_body: str, status_code: int) -> tuple[int, str, str]:
    code = status_code
    status_str = ""
    message = raw_body.strip() or f"Upstream request failed ({status_code})"
    if message.startswith("{") and message.endswith("}"):
        try:
            parsed = json.loads(message)
            inner = parsed.get("error") if isinstance(parsed, dict) else None
            if isinstance(inner, dict):
                if isinstance(inner.get("code"), int):
                    code = inner["code"]
                if isinstance(inner.get("type"), str):
                    status_str = inner["type"]
                elif isinstance(inner.get("status"), str):
                    status_str = inner["status"]
                if isinstance(inner.get("message"), str):
                    message = inner["message"]
            elif isinstance(inner, str):
                message = inner
        except Exception:
            pass
    return code, status_str.upper(), message


def _is_transient_error(code: int, status_str: str, message: str) -> bool:
    msg = message.lower()
    return (
        code in (408, 500, 502, 503, 504)
        or status_str in ("UNAVAILABLE", "INTERNAL", "SERVER_ERROR")
        or "high demand" in msg
        or "overloaded" in msg
        or "temporarily unavailable" in msg
        or "timed out" in msg
        or "connection reset" in msg
    )


def _is_model_unavailable_error(code: int, message: str) -> bool:
    msg = message.lower()
    return code in (400, 404) and (
        "model" in msg
        and (
            "not found" in msg
            or "does not exist" in msg
            or "decommissioned" in msg
            or "unsupported" in msg
            or "not available" in msg
        )
    )


def _to_friendly_error(code: int, status_str: str, message: str) -> GeminiServiceError:
    if _is_transient_error(code, status_str, message):
        return GeminiServiceError(
            "Groq AI is temporarily busy. Please wait a few seconds and try again.",
            status_code=503,
            retryable=True,
        )
    if code == 429 or "rate_limit" in status_str.lower() or "RESOURCE_EXHAUSTED" in status_str:
        return GeminiServiceError(
            "Groq API rate limit reached. Please wait a moment and try again, or check your Groq quota.",
            status_code=429,
            retryable=True,
        )
    if (
        code in (401, 403)
        or status_str in ("AUTHENTICATION_ERROR", "PERMISSION_DENIED")
        or "invalid_api_key" in message.lower()
        or "invalid api key" in message.lower()
        or "unauthorized" in message.lower()
    ):
        return GeminiServiceError(
            "Your Groq API key could not be authorized. Please verify GROQ_API_KEY in Settings > Secrets.",
            status_code=403,
            retryable=False,
        )
    if _is_model_unavailable_error(code, message):
        return GeminiServiceError(
            f"Requested Groq model is unavailable: {message}",
            status_code=502,
            retryable=True,
        )
    safe_status = code if 400 <= code < 600 else 500
    return GeminiServiceError(
        message or "The Groq AI service could not complete this request right now.",
        status_code=safe_status,
        retryable=False,
    )


def _clean_trailing_commas(text: str) -> str:
    return re.sub(r",\s*([}\]])", r"\1", text)


def _parse_json_object(raw_text: str) -> dict[str, Any]:
    """Resiliently extract and parse the primary JSON object from an LLM response."""
    cleaned = raw_text.lstrip("\ufeff").strip()
    # Strip closed <think>...</think> blocks
    cleaned = re.sub(r"<think>[\s\S]*?</think>", "", cleaned, flags=re.IGNORECASE).strip()
    # Strip unclosed <think> prefix if the model omitted </think>
    if cleaned.lower().startswith("<think>"):
        brace_idx = cleaned.find("{")
        if brace_idx != -1:
            cleaned = cleaned[brace_idx:]

    candidates: list[str] = [cleaned]

    # Extract any fenced ```json ... ``` or ``` ... ``` blocks anywhere in the text
    for match in re.finditer(r"```(?:json)?\s*([\s\S]*?)```", cleaned, flags=re.IGNORECASE):
        block = match.group(1).strip()
        if block:
            candidates.insert(0, block)

    decoder = json.JSONDecoder(strict=False)

    for cand in candidates:
        # Pass 1: Direct parse
        for variant in (cand, _clean_trailing_commas(cand)):
            try:
                parsed = json.loads(variant, strict=False)
                if isinstance(parsed, dict):
                    return parsed
            except json.JSONDecodeError:
                pass

        # Pass 2: Scan for largest valid JSON object via raw_decode (handles leading/trailing prose)
        best_obj: dict[str, Any] | None = None
        best_len = -1
        for variant in (cand, _clean_trailing_commas(cand)):
            pos = 0
            while True:
                idx = variant.find("{", pos)
                if idx == -1:
                    break
                try:
                    obj, end_idx = decoder.raw_decode(variant, idx)
                    if isinstance(obj, dict) and (end_idx - idx) > best_len:
                        best_obj = obj
                        best_len = end_idx - idx
                    pos = max(idx + 1, end_idx)
                except json.JSONDecodeError:
                    pos = idx + 1
            if best_obj is not None:
                return best_obj

    raise json.JSONDecodeError("No valid JSON object found in model response.", cleaned, 0)


def _extract_failed_generation(raw_error_text: str) -> str | None:
    try:
        parsed = json.loads(raw_error_text)
        err = parsed.get("error") if isinstance(parsed, dict) else None
        if isinstance(err, dict) and isinstance(err.get("failed_generation"), str):
            return err["failed_generation"]
    except Exception:
        pass
    return None


def _single_chat_completion_request(
    *,
    host: str,
    port: int,
    endpoint_path: str,
    model: str,
    messages: list[dict[str, Any]],
    api_key: str,
    use_json_mode: bool = True,
    disable_reasoning: bool = True,
) -> str:
    payload: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": 0.1,
        "max_completion_tokens": 4096,
    }
    if use_json_mode:
        payload["response_format"] = {"type": "json_object"}
    # Qwen3 reasoning models on Groq default to <think> mode; set reasoning_effort=none for clean fast JSON
    if disable_reasoning and "qwen" in model.lower():
        payload["reasoning_effort"] = "none"

    body_bytes = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Authorization": f"Bearer {api_key}",
        "User-Agent": USER_AGENT,
        "Connection": "keep-alive",
    }

    conn = _CONNECTION_POOL.acquire(host, port)
    try:
        conn.request("POST", endpoint_path, body=body_bytes, headers=headers)
        response = conn.getresponse()
        raw_bytes = response.read()
        status_code = response.status
        raw_text = raw_bytes.decode("utf-8", errors="replace")
    except (http.client.HTTPException, OSError, TimeoutError) as exc:
        _CONNECTION_POOL.discard(conn)
        raise GeminiServiceError(str(exc) or "Network error reaching Groq API.", 503, True)
    else:
        if status_code >= 500:
            _CONNECTION_POOL.discard(conn)
        else:
            _CONNECTION_POOL.release(host, port, conn)

    lower_err = raw_text.lower()

    # If model rejects reasoning_effort parameter, retry immediately without it
    if status_code == 400 and disable_reasoning and "reasoning_effort" in lower_err:
        return _single_chat_completion_request(
            host=host,
            port=port,
            endpoint_path=endpoint_path,
            model=model,
            messages=messages,
            api_key=api_key,
            use_json_mode=use_json_mode,
            disable_reasoning=False,
        )

    # On json_validate_failed, try recovering valid JSON from failed_generation first, then retry without response_format
    if status_code == 400 and use_json_mode and (
        "response_format" in lower_err or "json_validate_failed" in lower_err
    ):
        failed_gen = _extract_failed_generation(raw_text)
        if failed_gen:
            try:
                recovered = _parse_json_object(failed_gen)
                return json.dumps(recovered, separators=(",", ":"))
            except json.JSONDecodeError:
                pass
        return _single_chat_completion_request(
            host=host,
            port=port,
            endpoint_path=endpoint_path,
            model=model,
            messages=messages,
            api_key=api_key,
            use_json_mode=False,
            disable_reasoning=disable_reasoning,
        )

    if status_code >= 400:
        code, status_str, message = _parse_error_payload(raw_text, status_code)
        raise _to_friendly_error(code, status_str, message)

    try:
        data = json.loads(raw_text)
    except json.JSONDecodeError as exc:
        raise GeminiServiceError(
            f"Received malformed JSON from Groq API: {exc}", status_code=502, retryable=True
        )

    choices = data.get("choices")
    if not isinstance(choices, list) or not choices:
        raise GeminiServiceError(
            "Groq API returned an empty response. Please try again with a clearer input.",
            status_code=502,
            retryable=True,
        )

    message_obj = choices[0].get("message") if isinstance(choices[0], dict) else None
    content = message_obj.get("content") if isinstance(message_obj, dict) else None

    if isinstance(content, str):
        joined = content.strip()
    elif isinstance(content, list):
        chunks = [
            str(item.get("text", ""))
            for item in content
            if isinstance(item, dict) and item.get("type") == "text"
        ]
        joined = "".join(chunks).strip()
    else:
        joined = ""

    if not joined:
        raise GeminiServiceError(
            "Groq API produced no text output. Please try again.",
            status_code=502,
            retryable=True,
        )
    return joined


def generate_json_with_retry(
    *,
    parts: list[dict[str, Any]],
    response_schema: dict[str, Any],
    model: str = NUTRISCAN_AI_MODEL,
    thinking_level: str = "LOW",  # noqa: ARG001 - kept for call-site compatibility
) -> Any:
    """
    Calls Groq OpenAI-compatible /chat/completions at https://api.groq.com/openai/v1/chat/completions
    with automatic vision-model routing for image scans, strict JSON schema instructions,
    exponential backoff retries, and fallback model switching.
    """
    api_key = _get_api_key()
    _, host, port, endpoint_path = _validate_base_url(get_ai_base_url())

    has_image, user_content = _convert_parts_to_openai_content(parts)

    if has_image:
        primary_model = _pick_groq_model("AI_VISION_MODEL", "qwen/qwen3.8-27b")
        fallback_model = _pick_groq_model(
            "AI_VISION_FALLBACK_MODEL", "meta-llama/llama-4-scout-17b-16e-instruct"
        )
    else:
        primary_model = _pick_groq_model(
            "AI_MODEL",
            model if (model and not model.startswith("free/")) else "llama-3.3-70b-versatile",
        )
        fallback_model = _pick_groq_model("AI_FALLBACK_MODEL", "llama-3.1-8b-instant")

    normalized_schema = _normalize_schema(response_schema)
    schema_json = json.dumps(normalized_schema, separators=(",", ":"))
    system_prompt = (
        "You are NutriScan's structured JSON food and nutrition intelligence engine. "
        "Respond with ONLY a single valid JSON object (no markdown fences, no commentary, no reasoning text) "
        f"strictly conforming to this JSON Schema: {schema_json}"
    )

    messages: list[dict[str, Any]] = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_content},
    ]

    attempts: list[tuple[str, float]] = [
        (primary_model, 0.0),
        (primary_model, 0.5),
    ]
    if fallback_model and fallback_model != primary_model:
        attempts.extend(
            [
                (fallback_model, 0.25),
                (fallback_model, 0.9),
            ]
        )

    last_error: GeminiServiceError | None = None

    for attempt_model, delay_s in attempts:
        if delay_s > 0:
            time.sleep(delay_s + random.uniform(0.0, 0.2))

        try:
            text = _single_chat_completion_request(
                host=host,
                port=port,
                endpoint_path=endpoint_path,
                model=attempt_model,
                messages=messages,
                api_key=api_key,
                use_json_mode=True,
                disable_reasoning=True,
            )
            return _parse_json_object(text)
        except json.JSONDecodeError:
            last_error = GeminiServiceError(
                "Groq AI returned invalid structured data. Please retry.",
                status_code=502,
                retryable=True,
            )
        except GeminiServiceError as err:
            last_error = err
            if not err.retryable:
                raise

    if last_error is not None:
        raise last_error
    raise GeminiServiceError(
        "The Groq AI service could not complete this request right now.", status_code=500
    )
