#!/usr/bin/env python3
"""
NutriScan High-Concurrency Python Backend Server (Python 3.11+ stdlib).

Concurrency & Reliability Architecture:
- Multi-threaded ThreadingHTTPServer (daemon threads, request_queue_size=256)
- Bounded concurrency semaphore (configurable via PYTHON_MAX_CONCURRENCY, default 64)
- Pooled HTTPS keep-alive connections to Gemini API (backend/gemini_client.py)
- Per-IP sliding-window rate limiter (60 req/min per client IP, clean 429 + Retry-After)
- Thread-safe TTL + LRU response cache for repeated medical-check / image-hash requests
- Strict input validation, 10MB body cap, and zero-PII-leak error handling
"""

from __future__ import annotations

import collections
import hashlib
import json
import os
import signal
import sys
import threading
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

# Ensure workspace root is importable when invoked as `python3 backend/server.py`
ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from backend.gemini_client import (  # noqa: E402
    NUTRISCAN_AI_MODEL,
    NUTRISCAN_FALLBACK_MODEL,
    NUTRISCAN_VISION_MODEL,
    GeminiServiceError,
    get_ai_base_url,
    is_ai_key_configured,
)
from backend.services.admin_auth import (  # noqa: E402
    AdminAuthManager,
    BackendMetrics,
)
from backend.services.barcode_intelligence import (  # noqa: E402
    BarcodeNotFoundError,
    clean_barcode,
    lookup_barcode_from_image,
    lookup_barcode_product,
)
from backend.services.compliance import (  # noqa: E402
    process_data_deletion_request,
)
from backend.services.input_security import (  # noqa: E402
    UnsafeInputError,
    require_optional_str,
    validate_json_payload,
    validate_query_string,
)
from backend.services.food_intelligence import (  # noqa: E402
    analyze_food_comprehensive,
    check_food_for_condition,
    classify_food,
)
from backend.services.fssai_standards import parse_optional_user_age  # noqa: E402
from backend.services.recipe_intelligence import (  # noqa: E402
    recommend_recipes,
    suggest_substitutions,
)

# Hosting platforms (Render, Railway, Fly, ...) inject PORT and need a public bind address.
# Locally the bridge sets PYTHON_BACKEND_HOST/PORT explicitly, so behaviour there is unchanged.
_PLATFORM_PORT = os.environ.get("PORT")
HOST = os.environ.get("PYTHON_BACKEND_HOST") or ("0.0.0.0" if _PLATFORM_PORT else "127.0.0.1")
PORT = int(os.environ.get("PYTHON_BACKEND_PORT") or _PLATFORM_PORT or "8001")
MAX_CONCURRENCY = max(16, min(512, int(os.environ.get("PYTHON_MAX_CONCURRENCY", "128"))))
MAX_BODY_BYTES = 10 * 1024 * 1024  # 10 MB cap
ALLOWED_MIME_TYPES = {"image/jpeg", "image/png", "image/webp"}

_CONCURRENCY_GATE = threading.BoundedSemaphore(MAX_CONCURRENCY)
_ACTIVE_REQUESTS = 0
_ACTIVE_LOCK = threading.Lock()


class SlidingWindowRateLimiter:
    """Thread-safe per-IP sliding-window rate limiter to protect multi-user capacity."""

    def __init__(self, max_requests: int = 60, window_seconds: float = 60.0):
        self._max_requests = max_requests
        self._window = window_seconds
        self._buckets: dict[str, collections.deque[float]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str) -> tuple[bool, int]:
        now = time.monotonic()
        cutoff = now - self._window
        with self._lock:
            dq = self._buckets.get(key)
            if dq is None:
                # Bound memory under heavy distinct-IP traffic
                if len(self._buckets) > 4096:
                    self._prune_locked(cutoff)
                dq = collections.deque()
                self._buckets[key] = dq
            while dq and dq[0] < cutoff:
                dq.popleft()
            if len(dq) >= self._max_requests:
                retry_after = max(1, int(self._window - (now - dq[0])) + 1)
                return False, retry_after
            dq.append(now)
            return True, 0

    def _prune_locked(self, cutoff: float) -> None:
        stale = [k for k, dq in self._buckets.items() if not dq or dq[-1] < cutoff]
        for k in stale:
            del self._buckets[k]

    def stats(self) -> dict[str, Any]:
        cutoff = time.monotonic() - self._window
        with self._lock:
            self._prune_locked(cutoff)
            return {
                "activeClients": len(self._buckets),
                "maxRequestsPerWindow": self._max_requests,
                "windowSeconds": int(self._window),
            }

    def reset(self) -> int:
        with self._lock:
            cleared = len(self._buckets)
            self._buckets.clear()
            return cleared


class TTLCache:
    """Thread-safe bounded LRU + TTL cache for fast repeat lookups under concurrent load."""

    def __init__(self, maxsize: int = 512, ttl_seconds: float = 300.0):
        self._maxsize = maxsize
        self._ttl = ttl_seconds
        self._store: collections.OrderedDict[str, tuple[float, Any]] = collections.OrderedDict()
        self._lock = threading.Lock()
        self._hits = 0
        self._misses = 0

    def get(self, key: str) -> Any | None:
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                self._misses += 1
                return None
            expires_at, val = entry
            if expires_at < now:
                del self._store[key]
                self._misses += 1
                return None
            self._store.move_to_end(key)
            self._hits += 1
            return val

    def set(self, key: str, value: Any, ttl_seconds: float | None = None) -> None:
        ttl = self._ttl if ttl_seconds is None else ttl_seconds
        expires_at = time.monotonic() + ttl
        with self._lock:
            self._store[key] = (expires_at, value)
            self._store.move_to_end(key)
            while len(self._store) > self._maxsize:
                self._store.popitem(last=False)

    def clear(self) -> int:
        with self._lock:
            cleared = len(self._store)
            self._store.clear()
            return cleared

    def stats(self) -> dict[str, Any]:
        now = time.monotonic()
        with self._lock:
            expired = [k for k, (exp, _) in self._store.items() if exp < now]
            for k in expired:
                del self._store[k]
            total_lookups = self._hits + self._misses
            hit_rate = round((self._hits / total_lookups) * 100.0, 1) if total_lookups > 0 else 0.0
            return {
                "entries": len(self._store),
                "maxEntries": self._maxsize,
                "hits": self._hits,
                "misses": self._misses,
                "hitRatePct": hit_rate,
            }


class SingleFlight:
    """Coalesces identical concurrent requests so N simultaneous callers share 1 upstream AI call."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._inflight: dict[str, dict[str, Any]] = {}

    def do(self, key: str, fn: Any) -> Any:
        with self._lock:
            flight = self._inflight.get(key)
            if flight is None:
                flight = {"event": threading.Event(), "value": None, "error": None}
                self._inflight[key] = flight
                is_leader = True
            else:
                is_leader = False

        if not is_leader:
            flight["event"].wait(timeout=60.0)
            if flight["error"] is not None:
                raise flight["error"]
            return flight["value"]

        try:
            result = fn()
            flight["value"] = result
            return result
        except Exception as exc:
            flight["error"] = exc
            raise
        finally:
            with self._lock:
                self._inflight.pop(key, None)
            flight["event"].set()


_RATE_LIMITER = SlidingWindowRateLimiter(max_requests=60, window_seconds=60.0)
_ADMIN_AUTH_LIMITER = SlidingWindowRateLimiter(max_requests=20, window_seconds=60.0)
_RESPONSE_CACHE = TTLCache(maxsize=1024, ttl_seconds=600.0)
_SINGLE_FLIGHT = SingleFlight()
_ADMIN_AUTH = AdminAuthManager()
_METRICS = BackendMetrics(recent_limit=30)

ENDPOINT_CATALOG: list[dict[str, str]] = [
    {"method": "GET", "path": "/api/health", "auth": "Public", "purpose": "Python runtime & live concurrency health probe"},
    {"method": "POST", "path": "/api/scanning/identify", "auth": "App", "purpose": "Identify food item & category from photo"},
    {"method": "POST", "path": "/api/scanning/barcode", "auth": "App", "purpose": "Lookup packaged food barcode (nutrition, ingredients, allergens, scores)"},
    {"method": "POST", "path": "/api/assessments/analyze", "auth": "App", "purpose": "Freshness, approximate nutrients & medical suitability"},
    {"method": "POST", "path": "/api/assessments/medical-check", "auth": "App", "purpose": "Check specific medical condition guidance for a food"},
    {"method": "POST", "path": "/api/recipes/recommend", "auth": "App", "purpose": "Personalized Smart Kitchen recipe recommendations"},
    {"method": "POST", "path": "/api/recipes/substitute", "auth": "App", "purpose": "Allergen- and condition-safe ingredient substitutions"},
    {"method": "POST", "path": "/api/compliance/data-deletion", "auth": "App", "purpose": "Issue hashed data-deletion receipt (data minimized)"},
    {"method": "GET", "path": "/api/admin/overview", "auth": "X-API-Key", "purpose": "Operational metrics, latency, cache & rate-limit snapshot"},
    {"method": "POST", "path": "/api/admin/cache/clear", "auth": "X-API-Key", "purpose": "Flush in-memory TTL response cache"},
    {"method": "POST", "path": "/api/admin/rate-limits/reset", "auth": "X-API-Key", "purpose": "Clear active per-IP rate-limiter windows"},
]


def _hash_key(*parts: Any) -> str:
    h = hashlib.sha256()
    for p in parts:
        h.update(str(p).encode("utf-8", errors="ignore"))
        h.update(b"\x1f")
    return h.hexdigest()


class ConcurrentHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True
    request_queue_size = 512


class NutriScanHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        # Keep stdout clean; log only errors via stderr
        return

    def _client_ip(self) -> str:
        forwarded = self.headers.get("X-Forwarded-For")
        if forwarded:
            return forwarded.split(",")[0].strip()[:64]
        return (self.client_address[0] if self.client_address else "127.0.0.1")[:64]

    def _send_json(
        self,
        status: int,
        payload: dict[str, Any],
        extra_headers: dict[str, str] | None = None,
    ) -> None:
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("X-Powered-By", "NutriScan-Python")
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> dict[str, Any]:
        length_header = self.headers.get("Content-Length")
        if not length_header:
            return {}
        try:
            content_length = int(length_header)
        except ValueError:
            raise ValueError("Invalid Content-Length header.")
        if content_length < 0 or content_length > MAX_BODY_BYTES:
            raise ValueError("Request payload exceeds the maximum allowed size (10 MB).")
        raw = self.rfile.read(content_length)
        try:
            data = json.loads(raw.decode("utf-8"))
        except Exception:
            raise ValueError("Request body must be valid JSON.")
        if not isinstance(data, dict):
            raise ValueError("Request JSON payload must be an object.")
        validate_json_payload(data)
        return data

    def _runtime_str(self) -> str:
        return f"python-{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"

    def _require_admin_key(self) -> bool:
        """Verify X-API-Key header with rate-limiting and constant-time check."""
        allowed, retry_after = _ADMIN_AUTH_LIMITER.allow(f"admin:{self._client_ip()}")
        if not allowed:
            self._send_json(
                HTTPStatus.TOO_MANY_REQUESTS,
                {"error": "Too many admin authentication attempts. Please wait a moment."},
                extra_headers={"Retry-After": str(retry_after)},
            )
            return False

        status_info = _ADMIN_AUTH.status()
        if not status_info["configured"]:
            self._send_json(
                HTTPStatus.UNAUTHORIZED,
                {
                    "error": "Admin X-API-Key has not been configured yet. Complete first-run setup or set ADMIN_API_KEY in server secrets.",
                    "needsSetup": True,
                },
            )
            return False

        provided_key = self.headers.get("X-API-Key")
        if not _ADMIN_AUTH.verify(provided_key):
            self._send_json(
                HTTPStatus.UNAUTHORIZED,
                {"error": "Invalid or missing X-API-Key header."},
            )
            return False
        return True

    def _build_admin_overview(self) -> dict[str, Any]:
        with _ACTIVE_LOCK:
            active = _ACTIVE_REQUESTS
        auth_status = _ADMIN_AUTH.status()
        return {
            "service": "NutriScan Python Backend",
            "runtime": self._runtime_str(),
            "host": HOST,
            "port": PORT,
            "dashboardPath": "/api",
            "authMode": auth_status["mode"],
            "claimedAt": auth_status["claimedAt"],
            "aiBaseUrl": get_ai_base_url(),
            "geminiConfigured": is_ai_key_configured(),
            "visionModel": (os.environ.get("AI_VISION_MODEL") or NUTRISCAN_VISION_MODEL).strip(),
            "primaryModel": (os.environ.get("AI_MODEL") or NUTRISCAN_AI_MODEL).strip(),
            "fallbackModel": (os.environ.get("AI_FALLBACK_MODEL") or NUTRISCAN_FALLBACK_MODEL).strip(),
            "concurrency": {
                "activeRequests": active,
                "maxConcurrency": MAX_CONCURRENCY,
            },
            "cache": _RESPONSE_CACHE.stats(),
            "rateLimiter": _RATE_LIMITER.stats(),
            "metrics": _METRICS.snapshot(),
            "catalog": ENDPOINT_CATALOG,
        }

    def do_GET(self) -> None:
        started = time.monotonic()
        path = self.path.split("?", 1)[0]
        status_code = HTTPStatus.OK

        def _respond(status: int, payload: dict[str, Any], extra_headers: dict[str, str] | None = None) -> None:
            nonlocal status_code
            status_code = status
            self._send_json(status, payload, extra_headers=extra_headers)

        try:
            try:
                validate_query_string(self.path)
            except UnsafeInputError as err:
                _respond(HTTPStatus.BAD_REQUEST, {"error": str(err)})
                return

            if path in ("/", "/api"):
                _respond(
                    HTTPStatus.OK,
                    {
                        "service": "NutriScan Python Backend",
                        "runtime": self._runtime_str(),
                        "port": PORT,
                        "dashboardPath": "/api",
                        "authHeader": "X-API-Key",
                        "healthEndpoint": "/api/health",
                    },
                )
                return

            if path in ("/health", "/api/health"):
                with _ACTIVE_LOCK:
                    active = _ACTIVE_REQUESTS
                _respond(
                    HTTPStatus.OK,
                    {
                        "ok": True,
                        "service": "NutriScan Python Backend",
                        "runtime": self._runtime_str(),
                        "port": PORT,
                        "maxConcurrency": MAX_CONCURRENCY,
                        "activeRequests": active,
                    },
                )
                return

            if path == "/api/admin/status":
                auth_status = _ADMIN_AUTH.status()
                _respond(
                    HTTPStatus.OK,
                    {
                        "configured": auth_status["configured"],
                        "mode": auth_status["mode"],
                        "claimedAt": auth_status["claimedAt"],
                        "runtime": self._runtime_str(),
                        "port": PORT,
                        "maxConcurrency": MAX_CONCURRENCY,
                    },
                )
                return

            if path == "/api/admin/overview":
                if not self._require_admin_key():
                    status_code = HTTPStatus.UNAUTHORIZED
                    return
                _respond(HTTPStatus.OK, self._build_admin_overview())
                return

            _respond(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found."})
        finally:
            if path not in ("/health", "/api/health", "/api/admin/status"):
                _METRICS.record("GET", path, int(status_code), (time.monotonic() - started) * 1000.0)

    def do_POST(self) -> None:
        global _ACTIVE_REQUESTS
        started = time.monotonic()
        path = self.path.split("?", 1)[0]
        recorded_status = 200

        try:
            validate_query_string(self.path)
        except UnsafeInputError as err:
            _METRICS.record("POST", path, 400, (time.monotonic() - started) * 1000.0)
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(err)})
            return

        # Admin setup & verify endpoints use dedicated brute-force limiter
        if path == "/api/admin/setup":
            allowed, retry_after = _ADMIN_AUTH_LIMITER.allow(f"setup:{self._client_ip()}")
            if not allowed:
                self._send_json(
                    HTTPStatus.TOO_MANY_REQUESTS,
                    {"error": "Too many setup attempts. Please wait and try again."},
                    extra_headers={"Retry-After": str(retry_after)},
                )
                return
            try:
                body = self._read_json_body()
                raw_key = body.get("adminApiKey")
                info = _ADMIN_AUTH.claim_initial_key(raw_key if isinstance(raw_key, str) else "")
                self._send_json(HTTPStatus.OK, info)
            except PermissionError as err:
                self._send_json(HTTPStatus.FORBIDDEN, {"error": str(err)})
            except ValueError as err:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(err)})
            return

        if path == "/api/admin/verify":
            if not self._require_admin_key():
                return
            auth_status = _ADMIN_AUTH.status()
            self._send_json(
                HTTPStatus.OK,
                {
                    "verified": True,
                    "mode": auth_status["mode"],
                    "runtime": self._runtime_str(),
                    "port": PORT,
                },
            )
            return

        if path == "/api/admin/cache/clear":
            if not self._require_admin_key():
                return
            cleared = _RESPONSE_CACHE.clear()
            _METRICS.record("POST", path, 200, (time.monotonic() - started) * 1000.0)
            self._send_json(HTTPStatus.OK, {"ok": True, "clearedEntries": cleared})
            return

        if path == "/api/admin/rate-limits/reset":
            if not self._require_admin_key():
                return
            cleared = _RATE_LIMITER.reset()
            _METRICS.record("POST", path, 200, (time.monotonic() - started) * 1000.0)
            self._send_json(HTTPStatus.OK, {"ok": True, "clearedClients": cleared})
            return

        allowed, retry_after = _RATE_LIMITER.allow(self._client_ip())
        if not allowed:
            _METRICS.record("POST", path, 429, (time.monotonic() - started) * 1000.0)
            self._send_json(
                HTTPStatus.TOO_MANY_REQUESTS,
                {"error": "Too many requests. Please wait a few seconds and try again."},
                extra_headers={"Retry-After": str(retry_after)},
            )
            return

        acquired = _CONCURRENCY_GATE.acquire(timeout=15.0)
        if not acquired:
            _METRICS.record("POST", path, 503, (time.monotonic() - started) * 1000.0)
            self._send_json(
                HTTPStatus.SERVICE_UNAVAILABLE,
                {"error": "Server is currently at peak concurrency. Please retry in a moment."},
                extra_headers={"Retry-After": "3"},
            )
            return

        with _ACTIVE_LOCK:
            _ACTIVE_REQUESTS += 1
            _METRICS.note_concurrency(_ACTIVE_REQUESTS)

        try:
            body = self._read_json_body()

            if path == "/api/scanning/identify":
                self._handle_identify(body)
            elif path == "/api/scanning/barcode":
                self._handle_barcode_lookup(body)
            elif path == "/api/assessments/analyze":
                self._handle_analyze(body)
            elif path == "/api/assessments/medical-check":
                self._handle_medical_check(body)
            elif path == "/api/recipes/recommend":
                self._handle_recommend_recipes(body)
            elif path == "/api/recipes/substitute":
                self._handle_substitute(body)
            elif path == "/api/compliance/data-deletion":
                receipt = process_data_deletion_request(body)
                self._send_json(HTTPStatus.OK, {"receipt": receipt})
            else:
                recorded_status = 404
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found."})
        except BarcodeNotFoundError as err:
            recorded_status = 404
            self._send_json(HTTPStatus.NOT_FOUND, {"error": str(err)})
        except ValueError as err:
            recorded_status = 400
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(err)})
        except GeminiServiceError as err:
            recorded_status = err.status_code
            extra = (
                {"Retry-After": str(max(1, int(round(err.retry_after or 3))))}
                if err.status_code == 429
                else None
            )
            self._send_json(err.status_code, {"error": err.message}, extra_headers=extra)
        except Exception as exc:
            recorded_status = 500
            sys.stderr.write(f"[NutriScan Python Backend] Unhandled error on {path}: {exc}\n")
            sys.stderr.flush()
            self._send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"error": "Unable to complete your request right now. Please try again."},
            )
        finally:
            with _ACTIVE_LOCK:
                _ACTIVE_REQUESTS -= 1
            _CONCURRENCY_GATE.release()
            _METRICS.record("POST", path, recorded_status, (time.monotonic() - started) * 1000.0)

    def _handle_identify(self, body: dict[str, Any]) -> None:
        image_base64 = body.get("imageBase64")
        mime_type = body.get("mimeType")
        hint = require_optional_str(body, "hint", 240)
        user_age = parse_optional_user_age(body.get("userAge"))

        has_image = (
            isinstance(image_base64, str)
            and 64 <= len(image_base64) <= 7_000_000
            and mime_type in ALLOWED_MIME_TYPES
        )
        has_hint = bool(hint and len(hint) >= 2)

        if not has_image and not has_hint:
            raise ValueError(
                "Please provide a valid JPEG, PNG, or WebP food image or describe the food item."
            )

        cache_key = _hash_key(
            "identify_v5",
            mime_type if has_image else "text",
            image_base64 if has_image else "",
            hint.lower() if has_hint else "",
            user_age if user_age is not None else "",
        )
        cached = _RESPONSE_CACHE.get(cache_key)
        if cached is not None:
            self._send_json(HTTPStatus.OK, {"classification": cached})
            return

        def _compute_identify() -> dict[str, Any]:
            hit = _RESPONSE_CACHE.get(cache_key)
            if hit is not None:
                return hit
            res = classify_food(
                image_base64=image_base64 if has_image else None,
                mime_type=mime_type if has_image else None,
                hint=hint if has_hint else None,
                user_age=user_age,
            )
            _RESPONSE_CACHE.set(cache_key, res, ttl_seconds=300.0)
            return res

        result = _SINGLE_FLIGHT.do(cache_key, _compute_identify)
        self._send_json(HTTPStatus.OK, {"classification": result})

    def _handle_barcode_lookup(self, body: dict[str, Any]) -> None:
        raw_conditions = body.get("medicalConditions")
        conditions = (
            [str(c).strip()[:60] for c in raw_conditions[:10] if str(c).strip()]
            if isinstance(raw_conditions, list)
            else None
        )
        raw_thresholds = body.get("thresholds")
        thresholds = raw_thresholds if isinstance(raw_thresholds, dict) else None
        user_age = parse_optional_user_age(body.get("userAge"))

        raw_barcode = body.get("barcode")
        image_base64 = body.get("imageBase64")
        mime_type = body.get("mimeType")

        if raw_barcode is not None and str(raw_barcode).strip():
            barcode = clean_barcode(raw_barcode)
            cache_key = _hash_key(
                "barcode_v3",
                barcode,
                json.dumps(conditions or [], sort_keys=True),
                json.dumps(thresholds or {}, sort_keys=True),
                user_age if user_age is not None else "",
            )
            cached = _RESPONSE_CACHE.get(cache_key)
            if cached is not None:
                self._send_json(HTTPStatus.OK, {"product": cached})
                return

            def _compute_barcode() -> dict[str, Any]:
                hit = _RESPONSE_CACHE.get(cache_key)
                if hit is not None:
                    return hit
                res = lookup_barcode_product(
                    barcode=barcode,
                    medical_conditions=conditions,
                    thresholds=thresholds,
                    user_age=user_age,
                )
                _RESPONSE_CACHE.set(cache_key, res, ttl_seconds=1800.0)
                return res

            product = _SINGLE_FLIGHT.do(cache_key, _compute_barcode)
            self._send_json(HTTPStatus.OK, {"product": product})
            return

        if (
            isinstance(image_base64, str)
            and 64 <= len(image_base64) <= 7_000_000
            and mime_type in ALLOWED_MIME_TYPES
        ):
            cache_key = _hash_key(
                "barcode-img-v3",
                mime_type,
                image_base64,
                json.dumps(conditions or [], sort_keys=True),
                json.dumps(thresholds or {}, sort_keys=True),
                user_age if user_age is not None else "",
            )
            cached = _RESPONSE_CACHE.get(cache_key)
            if cached is not None:
                self._send_json(HTTPStatus.OK, {"product": cached})
                return

            def _compute_barcode_img() -> dict[str, Any]:
                hit = _RESPONSE_CACHE.get(cache_key)
                if hit is not None:
                    return hit
                res = lookup_barcode_from_image(
                    image_base64=image_base64,
                    mime_type=mime_type,
                    medical_conditions=conditions,
                    thresholds=thresholds,
                    user_age=user_age,
                )
                _RESPONSE_CACHE.set(cache_key, res, ttl_seconds=900.0)
                return res

            product = _SINGLE_FLIGHT.do(cache_key, _compute_barcode_img)
            self._send_json(HTTPStatus.OK, {"product": product})
            return

        raise ValueError("Please provide a valid 6 to 14 digit product barcode or a barcode photo.")

    def _handle_analyze(self, body: dict[str, Any]) -> None:
        image_base64 = body.get("imageBase64")
        mime_type = body.get("mimeType")
        food_name = require_optional_str(body, "confirmedFoodName", 120)
        category = require_optional_str(body, "confirmedCategory", 40)

        raw_visual = body.get("visualInspection")
        visual_inspection: dict[str, Any] | None = None
        if isinstance(raw_visual, dict) and str(raw_visual.get("visibleConditionSummary") or "").strip():
            raw_abn = raw_visual.get("abnormalities")
            visual_inspection = {
                "visibleConditionSummary": str(raw_visual.get("visibleConditionSummary") or "").strip()[:400],
                "abnormalities": [
                    str(x).strip()[:120] for x in (raw_abn[:8] if isinstance(raw_abn, list) else []) if str(x).strip()
                ],
                "hasConcerningVisualCues": bool(raw_visual.get("hasConcerningVisualCues")),
            }

        has_valid_image = (
            isinstance(image_base64, str)
            and 64 <= len(image_base64) <= 7_000_000
            and mime_type in ALLOWED_MIME_TYPES
        )

        if (
            (not visual_inspection and not has_valid_image)
            or not food_name
            or len(food_name) > 120
            or not category
            or len(category) > 40
        ):
            raise ValueError("Invalid food assessment request payload.")

        conf = body.get("classificationConfidence", 75)
        try:
            conf_num = min(100.0, max(0.0, float(conf)))
        except (TypeError, ValueError):
            conf_num = 75.0

        raw_conditions = body.get("medicalConditions")
        conditions = (
            [str(c).strip()[:60] for c in raw_conditions[:20] if str(c).strip()]
            if isinstance(raw_conditions, list)
            else None
        )

        raw_ctx = body.get("userContext")
        user_ctx = {}
        if isinstance(raw_ctx, dict):
            user_ctx = {
                "purchaseDate": str(raw_ctx.get("purchaseDate") or "")[:32] or None,
                "openingDate": str(raw_ctx.get("openingDate") or "")[:32] or None,
                "storageLocation": str(raw_ctx.get("storageLocation") or "")[:80] or None,
                "storageConditions": str(raw_ctx.get("storageConditions") or "")[:240] or None,
            }

        raw_thresholds = body.get("thresholds")
        thresholds = raw_thresholds if isinstance(raw_thresholds, dict) else None
        raw_detected_items = body.get("detectedItems")
        detected_items = (
            [it for it in raw_detected_items[:10] if isinstance(it, dict)]
            if isinstance(raw_detected_items, list)
            else None
        )

        raw_100g = body.get("nutrientsPer100g")
        precomputed_100g = raw_100g if isinstance(raw_100g, dict) else None
        raw_est_ing = body.get("estimatedIngredients")
        precomputed_ingredients = (
            [it for it in raw_est_ing[:10] if isinstance(it, dict)]
            if isinstance(raw_est_ing, list)
            else None
        )
        user_age = parse_optional_user_age(body.get("userAge"))

        cache_key = _hash_key(
            "analyze_v4",
            food_name.lower(),
            category.lower(),
            int(round(conf_num)),
            json.dumps(conditions or [], sort_keys=True),
            json.dumps(user_ctx, sort_keys=True),
            json.dumps(thresholds or {}, sort_keys=True),
            json.dumps(detected_items or [], sort_keys=True),
            json.dumps(precomputed_100g or {}, sort_keys=True),
            json.dumps(visual_inspection, sort_keys=True) if visual_inspection else (image_base64 or ""),
            user_age if user_age is not None else "",
        )
        cached = _RESPONSE_CACHE.get(cache_key)
        if cached is not None:
            self._send_json(HTTPStatus.OK, {"analysis": cached})
            return

        def _compute_analyze() -> dict[str, Any]:
            hit = _RESPONSE_CACHE.get(cache_key)
            if hit is not None:
                return hit
            res = analyze_food_comprehensive(
                image_base64=image_base64 if (has_valid_image and not visual_inspection) else None,
                mime_type=mime_type if (has_valid_image and not visual_inspection) else None,
                confirmed_food_name=food_name,
                confirmed_category=category,
                classification_confidence=conf_num,
                medical_conditions=conditions,
                user_context=user_ctx,
                visual_inspection=visual_inspection,
                thresholds=thresholds,
                detected_items=detected_items,
                precomputed_nutrients_100g=precomputed_100g,
                precomputed_ingredients=precomputed_ingredients,
                user_age=user_age,
            )
            _RESPONSE_CACHE.set(cache_key, res, ttl_seconds=600.0)
            return res

        analysis = _SINGLE_FLIGHT.do(cache_key, _compute_analyze)
        self._send_json(HTTPStatus.OK, {"analysis": analysis})

    def _handle_medical_check(self, body: dict[str, Any]) -> None:
        food_name = require_optional_str(body, "foodName", 120)
        category = require_optional_str(body, "category", 40) or "other"
        condition = require_optional_str(body, "condition", 80)
        raw_nutrients = body.get("keyNutrients")
        user_age = parse_optional_user_age(body.get("userAge"))

        if not food_name or len(condition) < 2:
            raise ValueError("Please enter a valid medical condition to check.")

        key_nutrients = (
            [str(n)[:120] for n in raw_nutrients[:16] if str(n).strip()]
            if isinstance(raw_nutrients, list)
            else None
        )

        cache_key = _hash_key(
            "medcheck_v2",
            food_name.lower(),
            category.lower(),
            condition.lower(),
            user_age if user_age is not None else "",
        )
        cached = _RESPONSE_CACHE.get(cache_key)
        if cached is not None:
            self._send_json(HTTPStatus.OK, {"guidance": cached})
            return

        def _compute_medcheck() -> dict[str, Any]:
            hit = _RESPONSE_CACHE.get(cache_key)
            if hit is not None:
                return hit
            res = check_food_for_condition(
                food_name=food_name,
                category=category,
                condition=condition,
                key_nutrients=key_nutrients,
                user_age=user_age,
            )
            _RESPONSE_CACHE.set(cache_key, res, ttl_seconds=1800.0)
            return res

        guidance = _SINGLE_FLIGHT.do(cache_key, _compute_medcheck)
        self._send_json(HTTPStatus.OK, {"guidance": guidance})

    def _handle_recommend_recipes(self, body: dict[str, Any]) -> None:
        inventory = body.get("inventory")
        if not isinstance(inventory, list) or len(inventory) > 50:
            raise ValueError("Invalid recipe recommendation request.")

        try:
            health_priority = min(100, max(0, int(round(float(body.get("healthPriority", 70))))))
            taste_priority = min(100, max(0, int(round(float(body.get("tastePriority", 70))))))
        except (TypeError, ValueError):
            raise ValueError("Health and taste priorities must be numbers between 0 and 100.")

        cook_with_what = bool(body.get("cookWithWhatIHave", False))
        count = body.get("count", 3)
        try:
            count_int = min(3, max(1, int(count)))
        except (TypeError, ValueError):
            count_int = 3

        profile = body.get("nutritionProfile")
        if not isinstance(profile, dict):
            profile = {"enabled": False}
        else:
            parsed_profile_age = parse_optional_user_age(profile.get("age"))
            if parsed_profile_age is not None:
                profile = {**profile, "age": parsed_profile_age}

        raw_thresholds = body.get("thresholds")
        thresholds = raw_thresholds if isinstance(raw_thresholds, dict) else None
        raw_extra = body.get("extraIngredients")
        extra_ingredients = (
            [str(x).strip()[:80] for x in raw_extra[:20] if str(x).strip()]
            if isinstance(raw_extra, list)
            else None
        )
        meal_type = (require_optional_str(body, "mealType", 32) or "any").lower()

        result = recommend_recipes(
            inventory=inventory,
            health_priority=health_priority,
            taste_priority=taste_priority,
            cook_with_what_i_have=cook_with_what,
            profile=profile,
            count=count_int,
            thresholds=thresholds,
            extra_ingredients=extra_ingredients,
            meal_type=meal_type,
        )
        self._send_json(HTTPStatus.OK, result)

    def _handle_substitute(self, body: dict[str, Any]) -> None:
        recipe_title = require_optional_str(body, "recipeTitle", 140)
        ingredient_name = require_optional_str(body, "ingredientName", 140)
        inventory = body.get("inventory")

        if (
            not recipe_title
            or not ingredient_name
            or not isinstance(inventory, list)
            or len(inventory) > 50
        ):
            raise ValueError("Please specify a recipe and ingredient to substitute.")

        profile = body.get("nutritionProfile")
        if not isinstance(profile, dict):
            profile = {"enabled": False}
        else:
            parsed_profile_age = parse_optional_user_age(profile.get("age"))
            if parsed_profile_age is not None:
                profile = {**profile, "age": parsed_profile_age}

        result = suggest_substitutions(
            recipe_title=recipe_title,
            ingredient_name=ingredient_name,
            inventory=inventory,
            profile=profile,
        )
        self._send_json(HTTPStatus.OK, result)


def main() -> None:
    server = ConcurrentHTTPServer((HOST, PORT), NutriScanHandler)

    def _shutdown(_signum: int, _frame: Any) -> None:
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, _shutdown)
    signal.signal(signal.SIGINT, _shutdown)

    sys.stdout.write(
        f"[NutriScan Python Backend] Listening on http://{HOST}:{PORT} "
        f"(Python {sys.version_info.major}.{sys.version_info.minor}, max_concurrency={MAX_CONCURRENCY})\n"
    )
    sys.stdout.flush()
    try:
        server.serve_forever()
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
