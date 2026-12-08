"""
High-concurrency Gemini REST client for NutriScan's Python backend.
Uses pooled HTTPS keep-alive connections, exponential backoff retries,
and automatic model fallback so many concurrent users can be served reliably.
"""

from __future__ import annotations

import http.client
import json
import os
import queue
import random
import ssl
import time
from typing import Any

NUTRISCAN_AI_MODEL = "gemini-4-hydrogen"
NUTRISCAN_FALLBACK_MODEL = "gemini-3.1-flash-lite"
GEMINI_HOST = "generativelanguage.googleapis.com"
USER_AGENT = "aistudio-build"


class GeminiServiceError(Exception):
    def __init__(self, message: str, status_code: int = 500, retryable: bool = False):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.retryable = retryable


class _HTTPSConnectionPool:
    """Thread-safe pool of reusable TLS connections to generativelanguage.googleapis.com."""

    def __init__(self, host: str, maxsize: int = 64, timeout: float = 45.0):
        self._host = host
        self._timeout = timeout
        self._ssl_context = ssl.create_default_context()
        self._pool: queue.LifoQueue[http.client.HTTPSConnection] = queue.LifoQueue(
            maxsize=maxsize
        )

    def acquire(self) -> http.client.HTTPSConnection:
        try:
            conn = self._pool.get_nowait()
            if conn.sock is not None:
                return conn
        except queue.Empty:
            pass
        return http.client.HTTPSConnection(
            self._host, timeout=self._timeout, context=self._ssl_context
        )

    def release(self, conn: http.client.HTTPSConnection) -> None:
        try:
            self._pool.put_nowait(conn)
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


_CONNECTION_POOL = _HTTPSConnectionPool(GEMINI_HOST, maxsize=64, timeout=45.0)


def _get_api_key() -> str:
    api_key = (os.environ.get("GEMINI_API_KEY") or "").strip()
    if not api_key or api_key == "MY_GEMINI_API_KEY":
        raise GeminiServiceError(
            "GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.",
            status_code=500,
            retryable=False,
        )
    return api_key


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
                if isinstance(inner.get("status"), str):
                    status_str = inner["status"]
                if isinstance(inner.get("message"), str):
                    message = inner["message"]
        except Exception:
            pass
    return code, status_str.upper(), message


def _is_transient_error(code: int, status_str: str, message: str) -> bool:
    msg = message.lower()
    return (
        code in (500, 502, 503, 504)
        or status_str in ("UNAVAILABLE", "INTERNAL")
        or "high demand" in msg
        or "overloaded" in msg
        or "temporarily unavailable" in msg
        or "timed out" in msg
        or "connection reset" in msg
    )


def _to_friendly_error(code: int, status_str: str, message: str) -> GeminiServiceError:
    if _is_transient_error(code, status_str, message):
        return GeminiServiceError(
            "The AI service is temporarily experiencing high demand. Please wait a few seconds and try again.",
            status_code=503,
            retryable=True,
        )
    if code == 429 or status_str == "RESOURCE_EXHAUSTED":
        return GeminiServiceError(
            "The AI service rate limit was reached. Please wait a moment and try again, or check your Gemini API key quota in Settings > Secrets.",
            status_code=429,
            retryable=True,
        )
    if (
        code in (401, 403)
        or status_str == "PERMISSION_DENIED"
        or "api_key_invalid" in message.lower()
        or "api key not valid" in message.lower()
    ):
        return GeminiServiceError(
            "Your Gemini API key could not be authorized. Please check GEMINI_API_KEY in Settings > Secrets.",
            status_code=403,
            retryable=False,
        )
    safe_status = code if 400 <= code < 600 else 500
    return GeminiServiceError(
        message or "The AI service could not complete this request right now.",
        status_code=safe_status,
        retryable=False,
    )


def _single_generate_request(model: str, payload: dict[str, Any], api_key: str) -> str:
    path = f"/v1beta/models/{model}:generateContent"
    body_bytes = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
        "User-Agent": USER_AGENT,
        "Connection": "keep-alive",
    }

    conn = _CONNECTION_POOL.acquire()
    try:
        conn.request("POST", path, body=body_bytes, headers=headers)
        response = conn.getresponse()
        raw_bytes = response.read()
        status_code = response.status
        raw_text = raw_bytes.decode("utf-8", errors="replace")
    except (http.client.HTTPException, OSError, TimeoutError) as exc:
        _CONNECTION_POOL.discard(conn)
        raise GeminiServiceError(str(exc) or "Network error reaching AI service.", 503, True)
    else:
        if status_code >= 500:
            _CONNECTION_POOL.discard(conn)
        else:
            _CONNECTION_POOL.release(conn)

    if status_code >= 400:
        code, status_str, message = _parse_error_payload(raw_text, status_code)
        raise _to_friendly_error(code, status_str, message)

    try:
        data = json.loads(raw_text)
    except json.JSONDecodeError as exc:
        raise GeminiServiceError(
            f"Received malformed JSON from AI service: {exc}", status_code=502, retryable=True
        )

    candidates = data.get("candidates")
    if not isinstance(candidates, list) or not candidates:
        raise GeminiServiceError(
            "AI service returned an empty response. Please try again with a clearer input.",
            status_code=502,
            retryable=True,
        )

    parts = candidates[0].get("content", {}).get("parts", [])
    text_chunks = [
        p.get("text", "")
        for p in parts
        if isinstance(p, dict) and isinstance(p.get("text"), str) and not p.get("thought")
    ]
    joined = "".join(text_chunks).strip()
    if not joined:
        raise GeminiServiceError(
            "AI service produced no text output. Please try again.",
            status_code=502,
            retryable=True,
        )
    return joined


def generate_json_with_retry(
    *,
    parts: list[dict[str, Any]],
    response_schema: dict[str, Any],
    model: str = NUTRISCAN_AI_MODEL,
    thinking_level: str = "LOW",
) -> Any:
    """
    Calls Gemini generateContent with exponential backoff retries on transient errors
    and automatic fallback to NUTRISCAN_FALLBACK_MODEL.
    """
    api_key = _get_api_key()
    attempts: list[tuple[str, float]] = [
        (model, 0.0),
        (model, 0.7),
        (model, 1.6),
    ]
    if model != NUTRISCAN_FALLBACK_MODEL:
        attempts.extend(
            [
                (NUTRISCAN_FALLBACK_MODEL, 0.4),
                (NUTRISCAN_FALLBACK_MODEL, 1.2),
            ]
        )

    last_error: GeminiServiceError | None = None

    for attempt_model, delay_s in attempts:
        if delay_s > 0:
            time.sleep(delay_s + random.uniform(0.0, 0.25))

        gen_config: dict[str, Any] = {
            "responseMimeType": "application/json",
            "responseSchema": response_schema,
        }
        # Only pass thinkingLevel for models supporting it; fallback flash-lite uses MINIMAL or omits LOW
        if attempt_model == NUTRISCAN_AI_MODEL and thinking_level:
            gen_config["thinkingConfig"] = {"thinkingLevel": thinking_level}

        payload = {
            "contents": [{"role": "user", "parts": parts}],
            "generationConfig": gen_config,
        }

        try:
            text = _single_generate_request(attempt_model, payload, api_key)
            cleaned = text.strip()
            if cleaned.startswith("```"):
                lines = cleaned.splitlines()
                if len(lines) >= 2 and lines[0].startswith("```"):
                    lines = lines[1:]
                if lines and lines[-1].strip().startswith("```"):
                    lines = lines[:-1]
                cleaned = "\n".join(lines).strip()
            return json.loads(cleaned)
        except json.JSONDecodeError:
            last_error = GeminiServiceError(
                "AI service returned invalid structured data. Please retry.",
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
        "The AI service could not complete this request right now.", status_code=500
    )
