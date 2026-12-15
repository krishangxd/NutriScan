"""
Defense-in-depth input validation for all NutriScan Python backend /api/* endpoints.

Rejects SQL injection patterns, NoSQL operator keys ($gt, $ne, $where, etc.),
prototype-pollution keys, null bytes, malformed Base64 image strings, and
excessively nested JSON payloads.
"""

from __future__ import annotations

import re
import urllib.parse
from typing import Any

MAX_JSON_DEPTH = 8
FORBIDDEN_KEYS = {"__proto__", "constructor", "prototype"}
BASE64_FIELD_NAMES = {"imageBase64"}
BASE64_RE = re.compile(r"^[A-Za-z0-9+/=\r\n]+$")

# High-precision SQL injection signatures tuned to avoid false positives on real food names
# (e.g. "Lay's", "Ben & Jerry's", "Select Cuts", "Drop Biscuits" remain allowed).
SQL_INJECTION_PATTERNS: tuple[re.Pattern[str], ...] = (
    # Boolean tautology injection: ' OR '1'='1, ' OR '1'='1', ' OR 1=1, " AND 1=1
    re.compile(
        r"(?:['\"`)\]]\s*|\b)(?:or|and)\s+(?:['\"`][^'\"`]{0,32}['\"`]\s*=\s*['\"`][^'\"`]{0,32}['\"`]?|\d+\s*=\s*\d+|true\b)",
        re.IGNORECASE,
    ),
    # Stacked SQL statements after semicolon: ; DROP TABLE, ; SELECT, ; DELETE, etc.
    re.compile(
        r";\s*(?:select|insert|update|delete|drop|alter|create|truncate|exec|execute|union|replace|grant|revoke|merge|call|declare)\b",
        re.IGNORECASE,
    ),
    # UNION SELECT injection
    re.compile(r"\bunion\s+(?:all\s+)?select\b", re.IGNORECASE),
    # Direct SQL DML/DDL clauses
    re.compile(r"\bselect\b[\s\S]{1,120}\bfrom\b", re.IGNORECASE),
    re.compile(r"\binsert\s+into\b", re.IGNORECASE),
    re.compile(r"\bdelete\s+from\b", re.IGNORECASE),
    re.compile(r"\bdrop\s+(?:table|database|schema|index|view)\b", re.IGNORECASE),
    re.compile(r"\balter\s+(?:table|database|user)\b", re.IGNORECASE),
    re.compile(r"\bupdate\s+[a-z0-9_.\"`\[\]]+\s+set\b", re.IGNORECASE),
    # SQL comment terminators after quotes or MySQL conditional comments
    re.compile(r"['\"`]\s*(?:--|#|/\*)"),
    re.compile(r"/\*![0-9]*"),
    # Blind / time-based / catalog SQL probes
    re.compile(
        r"\b(?:pg_sleep|waitfor\s+delay|benchmark\s*\(|sleep\s*\(\s*\d+|extractvalue\s*\(|updatexml\s*\(|load_file\s*\(|into\s+(?:outfile|dumpfile)|information_schema|sqlite_master|pg_catalog)\b",
        re.IGNORECASE,
    ),
)


class UnsafeInputError(ValueError):
    """Raised when an API request contains SQL/NoSQL injection or malformed payloads."""


def contains_sql_injection(value: str) -> bool:
    if not value:
        return False
    if "\x00" in value:
        return True
    for pattern in SQL_INJECTION_PATTERNS:
        if pattern.search(value):
            return True
    return False


def validate_query_string(raw_path: str) -> None:
    """Validate URL query parameters on GET/POST requests for SQL/NoSQL injection."""
    if "?" not in raw_path:
        return
    query = raw_path.split("?", 1)[1]
    if not query:
        return
    decoded_full = urllib.parse.unquote_plus(query)
    if "\x00" in decoded_full or contains_sql_injection(decoded_full):
        raise UnsafeInputError("Potentially unsafe SQL or query syntax detected in URL parameters.")

    for key, value in urllib.parse.parse_qsl(query, keep_blank_values=True):
        if key.startswith("$") or key in FORBIDDEN_KEYS:
            raise UnsafeInputError("Invalid query parameter name.")
        if contains_sql_injection(key) or contains_sql_injection(value):
            raise UnsafeInputError("Potentially unsafe SQL or query syntax detected in URL parameters.")


def _inspect_value(value: Any, depth: int, field_name: str | None = None) -> None:
    if depth > MAX_JSON_DEPTH:
        raise UnsafeInputError("Request payload nesting exceeds the maximum allowed depth.")

    if isinstance(value, str):
        if "\x00" in value:
            raise UnsafeInputError("Invalid null byte detected in request payload.")
        if field_name in BASE64_FIELD_NAMES:
            if len(value) > 7_000_000 or (len(value) > 0 and not BASE64_RE.match(value)):
                raise UnsafeInputError("Invalid Base64 image payload.")
            return
        if contains_sql_injection(value):
            raise UnsafeInputError("Potentially unsafe SQL or query syntax detected in request input.")
        return

    if isinstance(value, list):
        for item in value:
            _inspect_value(item, depth + 1)
        return

    if isinstance(value, dict):
        for k, v in value.items():
            if not isinstance(k, str):
                raise UnsafeInputError("JSON object keys must be strings.")
            if k.startswith("$") or k in FORBIDDEN_KEYS or "\x00" in k:
                raise UnsafeInputError("Disallowed operator or reserved key detected in request payload.")
            if contains_sql_injection(k):
                raise UnsafeInputError("Potentially unsafe SQL or query syntax detected in request key.")
            _inspect_value(v, depth + 1, k)


def validate_json_payload(payload: dict[str, Any]) -> None:
    """Recursively validate parsed JSON payloads against SQL/NoSQL injection."""
    if not isinstance(payload, dict):
        raise UnsafeInputError("Request JSON payload must be an object.")
    _inspect_value(payload, 0)


def require_optional_str(payload: dict[str, Any], field: str, max_len: int) -> str:
    """Safely extract an optional string field, rejecting non-string objects (e.g. NoSQL dicts)."""
    val = payload.get(field)
    if val is None:
        return ""
    if not isinstance(val, str):
        raise UnsafeInputError(f'Field "{field}" must be a text string.')
    return val.strip()[:max_len]
