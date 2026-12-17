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
    os.environ.get("AI_VISION_MODEL") or "meta-llama/llama-4-maverick-17b-128e-instruct"
).strip()
NUTRISCAN_FALLBACK_MODEL = (
    os.environ.get("AI_FALLBACK_MODEL") or "llama-3.1-8b-instant"
).strip()
NUTRISCAN_VISION_FALLBACK_MODEL = (
    os.environ.get("AI_VISION_FALLBACK_MODEL")
    or "meta-llama/llama-4-scout-17b-16e-instruct"
).strip()
_DEFAULT_VISION_CHAIN = (
    "meta-llama/llama-4-maverick-17b-128e-instruct",
    "meta-llama/llama-4-scout-17b-16e-instruct",
    "qwen/qwen3.8-27b",
)
_DEFAULT_TEXT_CHAIN = (
    "llama-3.3-70b-versatile",
    "openai/gpt-oss-120b",
    "qwen/qwen3-32b",
    "llama-3.1-8b-instant",
)
_FREE_GEMINI_MODELS = (
    "gemini-4-hydrogen",
    "gemini-3.5-flash-lite",
)
USER_AGENT = "NutriScan-Python/1.0 (Groq-OpenAI-Compatible)"
POOL_MAX_SIZE = max(16, min(512, int(os.environ.get("PYTHON_MAX_CONCURRENCY", "128"))))

_PLACEHOLDER_KEYS = {
    "MY_GEMINI_API_KEY",
    "MY_GROQ_API_KEY",
    "MY_API_KEY",
    "YOUR_API_KEY",
    "REPLACE_ME",
}

# Process-local caches so dead/unsupported models or parameter quirks never waste repeated round-trips
_MODEL_STATE_LOCK = threading.Lock()
_UNAVAILABLE_MODELS: dict[str, float] = {}  # model_id -> monotonic expiry
_NO_JSON_MODE_MODELS: set[str] = set()
_NO_REASONING_PARAM_MODELS: set[str] = set()
_UNAVAILABLE_MODEL_TTL_S = 600.0


def _mark_model_unavailable(model: str) -> None:
    with _MODEL_STATE_LOCK:
        _UNAVAILABLE_MODELS[model] = time.monotonic() + _UNAVAILABLE_MODEL_TTL_S


def _is_model_marked_unavailable(model: str) -> bool:
    now = time.monotonic()
    with _MODEL_STATE_LOCK:
        exp = _UNAVAILABLE_MODELS.get(model)
        if exp is None:
            return False
        if exp < now:
            del _UNAVAILABLE_MODELS[model]
            return False
        return True


def _clear_model_state_caches() -> None:
    with _MODEL_STATE_LOCK:
        _UNAVAILABLE_MODELS.clear()
        _NO_JSON_MODE_MODELS.clear()
        _NO_REASONING_PARAM_MODELS.clear()


class GeminiServiceError(Exception):
    def __init__(
        self,
        message: str,
        status_code: int = 500,
        retryable: bool = False,
        model_unavailable: bool = False,
    ):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.retryable = retryable
        self.model_unavailable = model_unavailable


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


def _is_google_gemini_key(api_key: str) -> bool:
    return api_key.startswith("AIza")


def is_ai_key_configured() -> bool:
    return bool(_resolve_api_key_raw())


def _get_api_key() -> str:
    api_key = _resolve_api_key_raw()
    if not api_key:
        raise GeminiServiceError(
            "Free AI API key is not configured yet. Set GROQ_API_KEY (or a free-tier GEMINI_API_KEY) in Settings > Secrets.",
            status_code=500,
            retryable=False,
        )
    return api_key


class _HTTPSConnectionPool:
    """Thread-safe pool of reusable TLS connections keyed by host:port."""

    def __init__(self, maxsize: int = 128, timeout: float = 30.0):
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


_CONNECTION_POOL = _HTTPSConnectionPool(maxsize=POOL_MAX_SIZE, timeout=30.0)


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
    # Put text instruction before image_url for consistent vision-model following across Llama 4 & Qwen
    for part in parts:
        if isinstance(part, dict) and part.get("text"):
            content_blocks.append({"type": "text", "text": str(part["text"])})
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
    if code == 404:
        return True
    if code in (400, 403):
        if "model" in msg and (
            "not found" in msg
            or "does not exist" in msg
            or "decommissioned" in msg
            or "deprecated" in msg
            or "unsupported" in msg
            or "not available" in msg
            or "do not have access" in msg
            or "not enabled" in msg
        ):
            return True
        if ("image_url" in msg or "vision" in msg or "multimodal" in msg or "image input" in msg) and (
            "not support" in msg or "unsupported" in msg or "invalid" in msg
        ):
            return True
    return False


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
    if _is_model_unavailable_error(code, message):
        return GeminiServiceError(
            f"Requested Groq model is unavailable: {message}",
            status_code=502,
            retryable=True,
            model_unavailable=True,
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

        # Pass 1.5: Recover complete array items if an outer wrapper like {"recipes":[{...},{... (truncated)}
        if re.match(r'^\{\s*"[a-zA-Z0-9_]+"\s*:\s*\[', cand):
            key_match = re.match(r'^\{\s*"([a-zA-Z0-9_]+)"\s*:\s*\[', cand)
            if key_match:
                outer_key = key_match.group(1)
                arr_start = key_match.end()
                recovered_items: list[Any] = []
                scan_pos = arr_start
                while scan_pos < len(cand):
                    while scan_pos < len(cand) and cand[scan_pos] in " \t\r\n,":
                        scan_pos += 1
                    if scan_pos >= len(cand) or cand[scan_pos] == "]":
                        break
                    try:
                        elem, end_idx = decoder.raw_decode(cand, scan_pos)
                        recovered_items.append(elem)
                        scan_pos = end_idx
                    except json.JSONDecodeError:
                        break
                if recovered_items:
                    return {outer_key: recovered_items}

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
    max_completion_tokens: int = 2048,
    use_json_mode: bool = True,
    disable_reasoning: bool = True,
) -> str:
    with _MODEL_STATE_LOCK:
        effective_json_mode = use_json_mode and (model not in _NO_JSON_MODE_MODELS)
        effective_disable_reasoning = (
            disable_reasoning
            and "qwen" in model.lower()
            and (model not in _NO_REASONING_PARAM_MODELS)
        )

    payload: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": 0.1,
        "max_completion_tokens": max(256, min(4096, int(max_completion_tokens))),
    }
    if effective_json_mode:
        payload["response_format"] = {"type": "json_object"}
    if effective_disable_reasoning:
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

    # If model rejects reasoning_effort parameter, cache that quirk and retry immediately without it
    if status_code == 400 and effective_disable_reasoning and "reasoning_effort" in lower_err:
        with _MODEL_STATE_LOCK:
            _NO_REASONING_PARAM_MODELS.add(model)
        return _single_chat_completion_request(
            host=host,
            port=port,
            endpoint_path=endpoint_path,
            model=model,
            messages=messages,
            api_key=api_key,
            max_completion_tokens=max_completion_tokens,
            use_json_mode=effective_json_mode,
            disable_reasoning=False,
        )

    # On json_validate_failed / response_format rejection, recover failed_generation first, else retry without response_format
    if status_code == 400 and effective_json_mode and (
        "response_format" in lower_err or "json_validate_failed" in lower_err
    ):
        failed_gen = _extract_failed_generation(raw_text)
        if failed_gen:
            try:
                recovered = _parse_json_object(failed_gen)
                return json.dumps(recovered, separators=(",", ":"))
            except json.JSONDecodeError:
                pass
        if "response_format" in lower_err:
            with _MODEL_STATE_LOCK:
                _NO_JSON_MODE_MODELS.add(model)
        return _single_chat_completion_request(
            host=host,
            port=port,
            endpoint_path=endpoint_path,
            model=model,
            messages=messages,
            api_key=api_key,
            max_completion_tokens=max_completion_tokens,
            use_json_mode=False,
            disable_reasoning=effective_disable_reasoning,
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


def _single_gemini_generate_content_request(
    *,
    model: str,
    system_prompt: str,
    parts: list[dict[str, Any]],
    api_key: str,
    max_completion_tokens: int = 2048,
) -> str:
    """Free-tier Google Gemini REST fallback (strictly gemini-4-hydrogen / gemini-3.5-flash-lite)."""
    gemini_parts: list[dict[str, Any]] = []
    for p in parts:
        if not isinstance(p, dict):
            continue
        if p.get("text"):
            gemini_parts.append({"text": str(p["text"])})
        elif isinstance(p.get("inlineData"), dict) and p["inlineData"].get("data"):
            gemini_parts.append(
                {
                    "inlineData": {
                        "mimeType": str(p["inlineData"].get("mimeType") or "image/jpeg"),
                        "data": str(p["inlineData"]["data"]),
                    }
                }
            )

    payload: dict[str, Any] = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": gemini_parts}],
        "generationConfig": {
            "temperature": 0.1,
            "maxOutputTokens": max(256, min(4096, int(max_completion_tokens))),
            "responseMimeType": "application/json",
        },
    }
    body_bytes = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    host = "generativelanguage.googleapis.com"
    endpoint_path = f"/v1beta/models/{model}:generateContent"
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "x-goog-api-key": api_key,
        "User-Agent": USER_AGENT,
        "Connection": "keep-alive",
    }

    conn = _CONNECTION_POOL.acquire(host, 443)
    try:
        conn.request("POST", endpoint_path, body=body_bytes, headers=headers)
        response = conn.getresponse()
        raw_bytes = response.read()
        status_code = response.status
        raw_text = raw_bytes.decode("utf-8", errors="replace")
    except (http.client.HTTPException, OSError, TimeoutError) as exc:
        _CONNECTION_POOL.discard(conn)
        raise GeminiServiceError(str(exc) or "Network error reaching Gemini API.", 503, True)
    else:
        if status_code >= 500:
            _CONNECTION_POOL.discard(conn)
        else:
            _CONNECTION_POOL.release(host, 443, conn)

    if status_code >= 400:
        code, status_str, message = _parse_error_payload(raw_text, status_code)
        raise _to_friendly_error(code, status_str, message)

    try:
        data = json.loads(raw_text)
    except json.JSONDecodeError as exc:
        raise GeminiServiceError(f"Malformed JSON from Gemini API: {exc}", 502, True)

    candidates = data.get("candidates")
    if isinstance(candidates, list) and candidates:
        content = candidates[0].get("content") if isinstance(candidates[0], dict) else None
        out_parts = content.get("parts") if isinstance(content, dict) else None
        if isinstance(out_parts, list):
            texts = [str(p.get("text", "")) for p in out_parts if isinstance(p, dict) and p.get("text")]
            joined = "".join(texts).strip()
            if joined:
                return joined

    raise GeminiServiceError("Free AI model returned no output. Please try again.", 502, True)


def _build_model_candidates(has_image: bool, requested_model: str) -> list[str]:
    ordered: list[str] = []

    def _add(m: str) -> None:
        cleaned = (m or "").strip()
        if cleaned and not cleaned.startswith("free/") and cleaned not in ordered:
            ordered.append(cleaned)

    if has_image:
        _add(_pick_groq_model("AI_VISION_MODEL", NUTRISCAN_VISION_MODEL))
        _add(_pick_groq_model("AI_VISION_FALLBACK_MODEL", NUTRISCAN_VISION_FALLBACK_MODEL))
        for default_vm in _DEFAULT_VISION_CHAIN:
            _add(default_vm)
    else:
        _add(
            _pick_groq_model(
                "AI_MODEL",
                requested_model
                if (requested_model and not requested_model.startswith("free/"))
                else "llama-3.3-70b-versatile",
            )
        )
        _add(_pick_groq_model("AI_FALLBACK_MODEL", "llama-3.1-8b-instant"))
        for default_tm in _DEFAULT_TEXT_CHAIN:
            _add(default_tm)

    # Prefer models not recently marked unavailable; keep unavailable ones at the tail as last resort
    healthy = [m for m in ordered if not _is_model_marked_unavailable(m)]
    return healthy if healthy else ordered


def generate_json_with_retry(
    *,
    parts: list[dict[str, Any]],
    response_schema: dict[str, Any],
    model: str = NUTRISCAN_AI_MODEL,
    thinking_level: str = "LOW",  # noqa: ARG001 - kept for call-site compatibility
    max_completion_tokens: int = 2048,
) -> Any:
    """
    Calls free-tier Groq (Llama 4 Maverick / Scout, Llama 3.3 70B, GPT-OSS 120B, Qwen3 32B)
    or free-tier Google Gemini (gemini-4-hydrogen / gemini-3.5-flash-lite) when an AIza key is used,
    with strict JSON schema enforcement and instant dead/rate-limited model fallback.
    """
    api_key = _get_api_key()
    normalized_schema = _normalize_schema(response_schema)
    schema_json = json.dumps(normalized_schema, separators=(",", ":"))
    system_prompt = (
        "You are NutriScan's structured JSON food and nutrition intelligence engine. "
        "Respond with ONLY a single valid JSON object (no markdown fences, no commentary, no reasoning text) "
        f"strictly conforming to this JSON Schema: {schema_json}"
    )

    if _is_google_gemini_key(api_key):
        last_gem_err: GeminiServiceError | None = None
        for gem_model in _FREE_GEMINI_MODELS:
            try:
                text = _single_gemini_generate_content_request(
                    model=gem_model,
                    system_prompt=system_prompt,
                    parts=parts,
                    api_key=api_key,
                    max_completion_tokens=max_completion_tokens,
                )
                return _parse_json_object(text)
            except json.JSONDecodeError:
                last_gem_err = GeminiServiceError(
                    "Free Gemini model returned invalid structured data. Please retry.",
                    status_code=502,
                    retryable=True,
                )
            except GeminiServiceError as err:
                last_gem_err = err
                if not err.retryable and not err.model_unavailable:
                    raise
        if last_gem_err is not None:
            raise last_gem_err

    _, host, port, endpoint_path = _validate_base_url(get_ai_base_url())
    has_image, user_content = _convert_parts_to_openai_content(parts)
    candidate_models = _build_model_candidates(has_image, model)

    messages: list[dict[str, Any]] = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_content},
    ]

    last_error: GeminiServiceError | None = None

    for idx, candidate_model in enumerate(candidate_models):
        # Try each model once immediately; retry once ONLY on transient network/5xx errors (never on 404/unavailable)
        max_tries_for_model = 2 if idx == 0 else 1
        for try_num in range(max_tries_for_model):
            if try_num > 0:
                time.sleep(0.35 + random.uniform(0.0, 0.15))

            try:
                text = _single_chat_completion_request(
                    host=host,
                    port=port,
                    endpoint_path=endpoint_path,
                    model=candidate_model,
                    messages=messages,
                    api_key=api_key,
                    max_completion_tokens=max_completion_tokens,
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
                # Move quickly to fallback model instead of stalling on same model
                break
            except GeminiServiceError as err:
                last_error = err
                if err.model_unavailable:
                    _mark_model_unavailable(candidate_model)
                    # Immediately advance to next fallback model with zero sleep
                    break
                if err.status_code == 429:
                    # Rate-limited on this model: immediately try next model (different model quota bucket)
                    break
                if not err.retryable:
                    raise

    # Optional cross-provider failover if a free Google GEMINI_API_KEY is also configured alongside GROQ_API_KEY
    gemini_fallback_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    if gemini_fallback_key and _is_google_gemini_key(gemini_fallback_key):
        for gem_model in _FREE_GEMINI_MODELS:
            try:
                text = _single_gemini_generate_content_request(
                    model=gem_model,
                    system_prompt=system_prompt,
                    parts=parts,
                    api_key=gemini_fallback_key,
                    max_completion_tokens=max_completion_tokens,
                )
                return _parse_json_object(text)
            except (GeminiServiceError, json.JSONDecodeError):
                continue

    if last_error is not None:
        raise last_error
    raise GeminiServiceError(
        "The free AI service could not complete this request right now.", status_code=500
    )
