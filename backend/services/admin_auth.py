"""
Server-side Admin X-API-Key verification and thread-safe operational metrics
for the NutriScan Python backend (internal port 8000, surfaced at /api).

Security model:
- Primary key source: server-side environment variable ADMIN_API_KEY.
- First-run preview bootstrap: if ADMIN_API_KEY is unset and no key has been
  claimed yet, a one-time atomic setup endpoint hashes a user-chosen key with
  scrypt + 16-byte random salt in server memory and locks itself immediately.
- A configured ADMIN_API_KEY environment variable always overrides any claimed
  fallback hash.
- Verification always uses constant-time comparison (hmac.compare_digest).
"""

from __future__ import annotations

import collections
import hashlib
import hmac
import os
import threading
import time
from datetime import datetime, timezone
from typing import Any


MIN_KEY_LENGTH = 12
MAX_KEY_LENGTH = 128


class AdminAuthManager:
    """Thread-safe X-API-Key authenticator with constant-time verification."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._claimed_salt: bytes | None = None
        self._claimed_hash: bytes | None = None
        self._claimed_at: str | None = None

    def _env_key(self) -> str:
        return os.environ.get("ADMIN_API_KEY", "").strip()

    def status(self) -> dict[str, Any]:
        env_key = self._env_key()
        if env_key:
            return {
                "configured": True,
                "mode": "env",
                "claimedAt": None,
            }
        with self._lock:
            if self._claimed_hash is not None:
                return {
                    "configured": True,
                    "mode": "claimed",
                    "claimedAt": self._claimed_at,
                }
        return {
            "configured": False,
            "mode": "unclaimed",
            "claimedAt": None,
        }

    def claim_initial_key(self, raw_key: str) -> dict[str, Any]:
        """Atomically claim a first-run admin X-API-Key if none is configured."""
        if self._env_key():
            raise PermissionError(
                "ADMIN_API_KEY is already configured on the server environment."
            )
        if not isinstance(raw_key, str):
            raise ValueError("Admin API key must be a text string.")
        candidate = raw_key.strip()
        if len(candidate) < MIN_KEY_LENGTH or len(candidate) > MAX_KEY_LENGTH:
            raise ValueError(
                f"Admin API key must be between {MIN_KEY_LENGTH} and {MAX_KEY_LENGTH} characters."
            )
        if any(ch.isspace() for ch in candidate):
            raise ValueError("Admin API key cannot contain spaces or line breaks.")

        salt = os.urandom(16)
        derived = hashlib.scrypt(
            candidate.encode("utf-8"),
            salt=salt,
            n=16384,
            r=8,
            p=1,
            dklen=32,
        )
        now_iso = datetime.now(timezone.utc).isoformat()

        with self._lock:
            if self._env_key() or self._claimed_hash is not None:
                raise PermissionError(
                    "An admin X-API-Key has already been configured for this server."
                )
            self._claimed_salt = salt
            self._claimed_hash = derived
            self._claimed_at = now_iso

        return {
            "configured": True,
            "mode": "claimed",
            "claimedAt": now_iso,
        }

    def verify(self, provided_key: str | None) -> bool:
        """Constant-time verification of X-API-Key header."""
        if not isinstance(provided_key, str):
            return False
        candidate = provided_key.strip()
        if not candidate or len(candidate) > MAX_KEY_LENGTH:
            return False

        env_key = self._env_key()
        if env_key:
            return hmac.compare_digest(
                candidate.encode("utf-8"),
                env_key.encode("utf-8"),
            )

        with self._lock:
            salt = self._claimed_salt
            expected = self._claimed_hash

        if salt is None or expected is None:
            return False

        derived = hashlib.scrypt(
            candidate.encode("utf-8"),
            salt=salt,
            n=16384,
            r=8,
            p=1,
            dklen=32,
        )
        return hmac.compare_digest(derived, expected)


class BackendMetrics:
    """Thread-safe operational telemetry (zero PII, zero headers/payloads stored)."""

    def __init__(self, recent_limit: int = 30) -> None:
        self._lock = threading.Lock()
        self._started_monotonic = time.monotonic()
        self._started_iso = datetime.now(timezone.utc).isoformat()
        self._total_requests = 0
        self._total_errors = 0
        self._peak_concurrency = 0
        self._endpoints: dict[str, dict[str, float]] = {}
        self._recent: collections.deque[dict[str, Any]] = collections.deque(
            maxlen=recent_limit
        )

    def note_concurrency(self, active_count: int) -> None:
        with self._lock:
            if active_count > self._peak_concurrency:
                self._peak_concurrency = active_count

    def record(self, method: str, path: str, status: int, duration_ms: float) -> None:
        # Strip any query string just in case
        clean_path = path.split("?", 1)[0][:120]
        rounded_ms = round(max(0.0, duration_ms), 1)
        now_iso = datetime.now(timezone.utc).isoformat()
        with self._lock:
            self._total_requests += 1
            if status >= 400:
                self._total_errors += 1

            stat = self._endpoints.get(clean_path)
            if stat is None:
                stat = {"hits": 0.0, "errors": 0.0, "total_ms": 0.0}
                self._endpoints[clean_path] = stat
            stat["hits"] += 1.0
            if status >= 400:
                stat["errors"] += 1.0
            stat["total_ms"] += rounded_ms

            self._recent.appendleft(
                {
                    "timestamp": now_iso,
                    "method": method.upper()[:8],
                    "path": clean_path,
                    "status": int(status),
                    "durationMs": rounded_ms,
                }
            )

    def snapshot(self) -> dict[str, Any]:
        uptime_seconds = int(max(0.0, time.monotonic() - self._started_monotonic))
        with self._lock:
            endpoints_list = []
            for path, stat in sorted(
                self._endpoints.items(), key=lambda kv: kv[1]["hits"], reverse=True
            ):
                hits = int(stat["hits"])
                avg_ms = round(stat["total_ms"] / hits, 1) if hits > 0 else 0.0
                endpoints_list.append(
                    {
                        "path": path,
                        "hits": hits,
                        "errors": int(stat["errors"]),
                        "avgLatencyMs": avg_ms,
                    }
                )
            return {
                "startedAt": self._started_iso,
                "uptimeSeconds": uptime_seconds,
                "totalRequests": self._total_requests,
                "totalErrors": self._total_errors,
                "peakConcurrency": self._peak_concurrency,
                "endpoints": endpoints_list,
                "recentActivity": list(self._recent),
            }
