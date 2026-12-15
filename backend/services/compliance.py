"""
Compliance endpoints for Data Deletion Requests and Email/Reminder Unsubscribe receipts.
Runs strictly in Python with input validation and data minimization.
"""

from __future__ import annotations

import datetime
import hashlib
import re
import secrets
from typing import Any

from backend.services.input_security import require_optional_str

EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def process_data_deletion_request(payload: dict[str, Any]) -> dict[str, Any]:
    email = require_optional_str(payload, "email", 200).lower()
    scope = require_optional_str(payload, "scope", 60) or "all_account_data"
    reason = require_optional_str(payload, "reason", 300)
    uid = require_optional_str(payload, "uid", 128)
    self_service_completed = bool(payload.get("selfServiceCompleted"))

    if not email and not uid:
        raise ValueError("Please provide the email address associated with your NutriScan account.")
    if email and not EMAIL_RE.match(email):
        raise ValueError("Please provide a valid email address.")
    if scope not in ("all_account_data", "nutrition_profile_only", "pantry_and_scans_only"):
        scope = "all_account_data"

    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
    reference_id = f"DEL-{secrets.token_hex(4).upper()}"
    # Data minimization: hash identifier for audit receipt without storing raw PII on server disk
    subject_hash = hashlib.sha256((uid or email).encode("utf-8")).hexdigest()[:16]

    return {
        "referenceId": reference_id,
        "status": "completed" if self_service_completed else "received",
        "scope": scope,
        "subjectDigest": subject_hash,
        "processedAt": now_iso,
        "estimatedCompletionWindow": "Immediate (self-service completed)"
        if self_service_completed
        else "Within 7 business days (and no later than 30 days under GDPR/DPDP)",
        "reasonRecorded": bool(reason),
        "supportEmail": "krishangxd@gmail.com",
    }
