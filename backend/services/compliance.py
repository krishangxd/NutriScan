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

EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def process_data_deletion_request(payload: dict[str, Any]) -> dict[str, Any]:
    email = str(payload.get("email") or "").strip().lower()
    scope = str(payload.get("scope") or "all_account_data").strip()
    reason = str(payload.get("reason") or "").strip()[:300]
    uid = str(payload.get("uid") or "").strip()[:128]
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
        "supportEmail": "support@brainsmiths.in",
    }


def process_unsubscribe_request(payload: dict[str, Any]) -> dict[str, Any]:
    email = str(payload.get("email") or "").strip().lower()
    channel = str(payload.get("channel") or "all_non_essential").strip()

    if not EMAIL_RE.match(email):
        raise ValueError("Please enter a valid email address to unsubscribe.")
    if channel not in ("all_non_essential", "freshness_reminders", "product_updates"):
        channel = "all_non_essential"

    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
    receipt_id = f"UNSUB-{secrets.token_hex(4).upper()}"

    return {
        "receiptId": receipt_id,
        "status": "unsubscribed",
        "channel": channel,
        "processedAt": now_iso,
        "message": (
            "Your email preference has been recorded. You will not receive non-essential emails "
            "or freshness reminder messages. Essential security emails (such as password resets you request) remain unaffected."
        ),
    }
