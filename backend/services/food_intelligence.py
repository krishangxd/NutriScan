"""
Food Classification, Comprehensive Visual/Freshness/Nutrient/Medical Assessment,
Macro-Calorie Consistency Reconciliation, Threshold Evaluation, and Deterministic Uncertainty Scoring — strictly in Python.
"""

from __future__ import annotations

import re
from typing import Any

from backend.gemini_client import NUTRISCAN_AI_MODEL, generate_json_with_retry

VALID_CATEGORIES = {
    "produce",
    "dairy",
    "bakery",
    "protein",
    "pantry",
    "prepared",
    "beverage",
    "other",
}

DEFAULT_MEDICAL_CONDITIONS = [
    "Type 2 Diabetes",
    "Hypertension (High BP)",
    "High Cholesterol",
    "Kidney Disease (CKD)",
]


def normalize_category(value: Any) -> str:
    raw = str(value or "").strip().lower()
    return raw if raw in VALID_CATEGORIES else "other"


def _normalize_verdict(raw: Any) -> str:
    s = str(raw or "").lower()
    if "avoid" in s or "limit strictly" in s or s == "no":
        return "Generally avoid"
    if "compatible" in s or "suitable" in s or s == "yes":
        return "Generally compatible"
    return "Eat with caution"


def _round_one(val: Any) -> float:
    try:
        n = float(val)
        return round(n, 1) if n >= 0 else 0.0
    except (TypeError, ValueError):
        return 0.0


def _to_nonneg_int(val: Any, fallback: int = 0) -> int:
    try:
        n = int(round(float(val)))
        return max(0, n)
    except (TypeError, ValueError):
        return fallback


def reconcile_macro_calories(nutrients: dict[str, Any]) -> dict[str, Any]:
    """
    Validates reported calories against Atwater macro energy (4*P + 4*C + 9*F).
    Corrects severe discrepancies or missing calorie estimates while preserving realistic fiber adjustments.
    """
    protein = float(nutrients.get("proteinGrams") or 0)
    carbs = float(nutrients.get("carbsGrams") or 0)
    fat = float(nutrients.get("fatGrams") or 0)
    fiber = min(carbs, float(nutrients.get("fiberGrams") or 0))
    sugar = float(nutrients.get("sugarGrams") or 0)
    sat_fat = float(nutrients.get("saturatedFatGrams") or 0)

    # Ensure sugar <= carbs and satFat <= fat for physical consistency
    if carbs > 0 and sugar > carbs:
        nutrients["sugarGrams"] = round(carbs, 1)
    if fat > 0 and sat_fat > fat:
        nutrients["saturatedFatGrams"] = round(fat, 1)

    net_carbs = max(0.0, carbs - fiber)
    # Insoluble/soluble fiber averages ~2 kcal/g
    expected = int(round(protein * 4.0 + net_carbs * 4.0 + fiber * 2.0 + fat * 9.0))
    reported = _to_nonneg_int(nutrients.get("calories"), 0)

    if expected > 15:
        if reported <= 0:
            nutrients["calories"] = expected
        else:
            max_val = max(reported, expected)
            diff_ratio = abs(reported - expected) / max_val
            if diff_ratio > 0.45:
                nutrients["calories"] = expected
            elif diff_ratio > 0.30:
                nutrients["calories"] = int(round((reported + expected) / 2.0))

    return nutrients


def evaluate_threshold_alerts(
    nutrients: dict[str, Any],
    thresholds: dict[str, Any] | None,
    *,
    basis_label: str = "",
) -> list[dict[str, Any]]:
    if not isinstance(thresholds, dict):
        return []

    specs = [
        ("calories", "Calories", "maxCaloriesPerServing", "kcal"),
        ("sugarGrams", "Sugar", "maxSugarGrams", "g"),
        ("carbsGrams", "Carbs", "maxCarbsGrams", "g"),
        ("sodiumMg", "Sodium", "maxSodiumMg", "mg"),
        ("saturatedFatGrams", "Sat. Fat", "maxSaturatedFatGrams", "g"),
    ]
    alerts: list[dict[str, Any]] = []
    suffix = f" ({basis_label})" if basis_label else ""

    for metric, label, limit_key, unit in specs:
        raw_limit = thresholds.get(limit_key)
        raw_actual = nutrients.get(metric)
        try:
            limit = float(raw_limit)
            actual = float(raw_actual)
        except (TypeError, ValueError):
            continue
        if limit <= 0 or actual <= 0:
            continue

        actual_clean = int(round(actual)) if unit in ("kcal", "mg") else round(actual, 1)
        limit_clean = int(round(limit))

        if actual > limit:
            alerts.append(
                {
                    "metric": metric,
                    "label": label,
                    "actual": actual_clean,
                    "limit": limit_clean,
                    "unit": unit,
                    "status": "exceeded",
                    "detail": f"{label}{suffix} is ~{actual_clean}{unit}, exceeding your {limit_clean}{unit} threshold.",
                }
            )
        elif actual >= limit * 0.85:
            alerts.append(
                {
                    "metric": metric,
                    "label": label,
                    "actual": actual_clean,
                    "limit": limit_clean,
                    "unit": unit,
                    "status": "near",
                    "detail": f"{label}{suffix} is ~{actual_clean}{unit}, near your {limit_clean}{unit} threshold.",
                }
            )
    return alerts


def enforce_medical_verdict_accuracy(
    medical_guidance: list[dict[str, str]],
    nutrients: dict[str, Any],
) -> list[dict[str, str]]:
    """
    Prevents overly optimistic LLM verdicts when actual nutrient values conflict with well-established thresholds.
    """
    sugar = float(nutrients.get("sugarGrams") or 0)
    carbs = float(nutrients.get("carbsGrams") or 0)
    fiber = float(nutrients.get("fiberGrams") or 0)
    sodium = float(nutrients.get("sodiumMg") or 0)
    sat_fat = float(nutrients.get("saturatedFatGrams") or 0)

    calibrated: list[dict[str, str]] = []
    for entry in medical_guidance:
        cond = entry["condition"]
        low = cond.lower()
        verdict = entry["verdict"]
        reason = entry["reason"]

        if any(k in low for k in ("diabet", "pcos", "insulin")):
            if sugar >= 30:
                verdict = "Generally avoid"
                if "sugar" not in reason.lower():
                    reason = f"High sugar (~{round(sugar, 1)}g) can spike blood glucose. {reason}"[:180]
            elif (sugar >= 16 or (carbs >= 45 and fiber < 4)) and verdict == "Generally compatible":
                verdict = "Eat with caution"

        elif any(k in low for k in ("hypertension", "high bp")):
            if sodium >= 700:
                verdict = "Generally avoid"
            elif sodium >= 400 and verdict == "Generally compatible":
                verdict = "Eat with caution"

        elif any(k in low for k in ("cholesterol", "heart", "fatty liver")):
            if sat_fat >= 10:
                verdict = "Generally avoid"
            elif sat_fat >= 5 and verdict == "Generally compatible":
                verdict = "Eat with caution"

        elif any(k in low for k in ("kidney", "ckd")):
            if sodium >= 600:
                verdict = "Generally avoid"
            elif sodium >= 350 and verdict == "Generally compatible":
                verdict = "Eat with caution"

        calibrated.append({"condition": cond, "verdict": verdict, "reason": reason})

    return calibrated


def build_key_nutrients_list(nutrients: dict[str, Any]) -> list[str]:
    macros = [
        f"Calories: ~{nutrients['calories']} kcal ({nutrients['servingBasis']})",
        f"Protein: ~{nutrients['proteinGrams']}g",
        f"Carbs: ~{nutrients['carbsGrams']}g",
        f"Fat: ~{nutrients['fatGrams']}g (Sat: ~{nutrients.get('saturatedFatGrams', 0.0)}g)",
        f"Fiber: ~{nutrients['fiberGrams']}g",
        f"Sugar: ~{nutrients['sugarGrams']}g",
        f"Sodium: ~{nutrients['sodiumMg']}mg",
    ]
    micros = [
        str(m).strip()
        for m in (nutrients.get("vitaminsAndMinerals") or [])
        if str(m).strip()
    ][:7]
    return (macros + micros)[:14]


def classify_food(image_base64: str, mime_type: str) -> dict[str, Any]:
    schema = {
        "type": "OBJECT",
        "properties": {
            "isFoodDetected": {"type": "BOOLEAN"},
            "detectedName": {"type": "STRING"},
            "detectedCategory": {"type": "STRING"},
            "alternativeCandidates": {"type": "ARRAY", "items": {"type": "STRING"}},
            "classificationConfidence": {"type": "INTEGER"},
            "suggestedStorageLocation": {"type": "STRING"},
            "suggestedQuantityAmount": {"type": "STRING"},
            "suggestedQuantityUnit": {"type": "STRING"},
            "clarifyingQuestions": {"type": "ARRAY", "items": {"type": "STRING"}},
            "visibleConditionSummary": {"type": "STRING"},
            "abnormalities": {"type": "ARRAY", "items": {"type": "STRING"}},
            "hasConcerningVisualCues": {"type": "BOOLEAN"},
        },
        "required": [
            "isFoodDetected",
            "detectedName",
            "detectedCategory",
            "alternativeCandidates",
            "classificationConfidence",
            "suggestedStorageLocation",
            "suggestedQuantityAmount",
            "suggestedQuantityUnit",
            "clarifyingQuestions",
            "visibleConditionSummary",
            "abnormalities",
            "hasConcerningVisualCues",
        ],
    }

    parsed = generate_json_with_retry(
        parts=[
            {
                "text": (
                    "Identify the primary food item visible in this photo AND briefly describe its observable outer surface condition. "
                    "Do NOT claim guaranteed food safety. If no food is visible, set isFoodDetected to false. "
                    "Pick detectedCategory from: produce, dairy, bakery, protein, pantry, prepared, beverage, other. "
                    "Pick suggestedStorageLocation from: Fridge, Crisper Drawer, Freezer, Pantry, Countertop, Cool Dark Shelf. "
                    "In visibleConditionSummary, concisely report observable surface traits (color, ripeness, bruising, wilting, spots, mold-like fuzz, sliminess). "
                    "List any visible blemishes or spoilage cues in abnormalities (or empty array if none), and set hasConcerningVisualCues=true only if mold, rot, sliminess, or severe spoilage is visible."
                )
            },
            {"inlineData": {"mimeType": mime_type, "data": image_base64}},
        ],
        response_schema=schema,
        model=NUTRISCAN_AI_MODEL,
        thinking_level="LOW",
        max_completion_tokens=600,
    )

    if not isinstance(parsed, dict):
        parsed = {}

    raw_qty = parsed.get("suggestedQuantityAmount", "1")
    try:
        qty_num = float(raw_qty)
        if qty_num <= 0:
            qty_num = 1
    except (TypeError, ValueError):
        qty_num = 1

    alternatives = parsed.get("alternativeCandidates")
    questions = parsed.get("clarifyingQuestions")
    raw_abnormalities = parsed.get("abnormalities")
    abnormalities = (
        [str(x).strip()[:120] for x in raw_abnormalities[:8] if str(x).strip()]
        if isinstance(raw_abnormalities, list)
        else []
    )
    visible_summary = str(
        parsed.get("visibleConditionSummary")
        or "Surface appearance was reviewed under current lighting conditions."
    )[:400]
    lowered_abn = " ".join(abnormalities).lower()
    has_concerning = bool(parsed.get("hasConcerningVisualCues")) or bool(
        re.search(r"mold|mould|fuzz|rot|spoil|slime|decay", lowered_abn)
    )

    return {
        "isFoodDetected": bool(parsed.get("isFoodDetected")),
        "detectedName": str(parsed.get("detectedName") or "Unidentified item")[:120],
        "detectedCategory": normalize_category(parsed.get("detectedCategory")),
        "alternativeCandidates": [str(x) for x in alternatives[:3]]
        if isinstance(alternatives, list)
        else [],
        "classificationConfidence": min(
            100, max(0, _to_nonneg_int(parsed.get("classificationConfidence"), 50))
        ),
        "suggestedStorageLocation": str(
            parsed.get("suggestedStorageLocation") or "Fridge"
        )[:80],
        "suggestedQuantityAmount": qty_num,
        "suggestedQuantityUnit": str(parsed.get("suggestedQuantityUnit") or "item")[:32],
        "clarifyingQuestions": [str(x) for x in questions[:3]]
        if isinstance(questions, list) and questions
        else ["When was this food purchased?", "Has the package been opened?"],
        "visualInspection": {
            "visibleConditionSummary": visible_summary,
            "abnormalities": abnormalities,
            "hasConcerningVisualCues": has_concerning,
        },
    }


def evaluate_uncertainty(
    *,
    food_name: str,
    classification_confidence: float,
    abnormalities: list[str],
    user_context: dict[str, Any],
    min_confidence_threshold: int = 60,
) -> dict[str, Any]:
    score = float(classification_confidence)
    notes: list[str] = []

    if not user_context.get("purchaseDate"):
        score -= 8
        notes.append(
            "Purchase date was not provided, increasing freshness range uncertainty."
        )
    if not user_context.get("storageLocation"):
        score -= 6
        notes.append("Storage location was not specified.")

    if abnormalities:
        notes.append(
            f"Visible surface cues noted ({', '.join(abnormalities)}); inspect closely by smell and texture."
        )
    else:
        notes.append(
            "Camera angle and ambient lighting can obscure bruising, hidden underside wear, or interior changes."
        )

    clamped = min(95, max(25, int(round(score))))
    below_threshold = clamped < min_confidence_threshold
    if below_threshold:
        notes.append(
            f"Overall scan confidence ({clamped}%) is below your {min_confidence_threshold}% threshold; inspect closely or rescan in brighter lighting."
        )

    if clamped >= 80:
        level = "Low"
    elif clamped >= 60:
        level = "Moderate"
    else:
        level = "High"

    return {
        "confidenceScore": clamped,
        "uncertaintyLevel": level,
        "belowConfidenceThreshold": below_threshold,
        "uncertaintyNote": " ".join(notes),
        "canDetermine": [
            f"Likely food category and approximate macro/micronutrient profile for {food_name}",
            "Observable outer surface color, bruising, wilting, or mold-like patterns",
            "General storage tips and informational nutrition notes for medical conditions",
        ],
        "cannotDetermine": [
            "Invisible bacteria (e.g., Salmonella, Listeria, E. coli) or toxins",
            "Internal spoilage, odor, firmness, or prior cold-chain temperature history",
            "A guaranteed expiry date or personalized clinical medical prescription",
        ],
    }


def analyze_food_comprehensive(
    *,
    image_base64: str | None = None,
    mime_type: str | None = None,
    confirmed_food_name: str,
    confirmed_category: str,
    classification_confidence: float = 75,
    medical_conditions: list[str] | None = None,
    user_context: dict[str, Any] | None = None,
    visual_inspection: dict[str, Any] | None = None,
    thresholds: dict[str, Any] | None = None,
) -> dict[str, Any]:
    category = normalize_category(confirmed_category)
    context = user_context or {}
    conditions = (
        [str(c).strip()[:60] for c in medical_conditions if str(c).strip()][:8]
        if medical_conditions
        else DEFAULT_MEDICAL_CONDITIONS
    )

    min_conf_threshold = 60
    if isinstance(thresholds, dict) and thresholds.get("minConfidenceThreshold") is not None:
        min_conf_threshold = min(90, max(30, _to_nonneg_int(thresholds.get("minConfidenceThreshold"), 60)))

    has_precomputed_visual = isinstance(visual_inspection, dict) and bool(
        str(visual_inspection.get("visibleConditionSummary") or "").strip()
    )

    visual_summary_in = (
        str(visual_inspection.get("visibleConditionSummary") or "").strip()[:400]
        if has_precomputed_visual and isinstance(visual_inspection, dict)
        else ""
    )
    visual_abnormalities_in = (
        [
            str(x).strip()[:120]
            for x in (visual_inspection.get("abnormalities") or [])
            if str(x).strip()
        ][:8]
        if has_precomputed_visual and isinstance(visual_inspection, dict)
        else []
    )
    visual_concern_in = (
        bool(visual_inspection.get("hasConcerningVisualCues"))
        if has_precomputed_visual and isinstance(visual_inspection, dict)
        else False
    )

    context_rows = [
        f"Food: {confirmed_food_name} ({category})",
        f"Purchase date: {context.get('purchaseDate') or 'Not provided'}",
        f"Opening date: {context.get('openingDate') or 'Not provided / Unopened'}",
        f"Storage location: {context.get('storageLocation') or 'Not provided'}",
        f"Storage conditions: {context.get('storageConditions') or 'Not provided'}",
        f"Medical conditions to evaluate: {', '.join(conditions)}",
    ]
    if has_precomputed_visual:
        context_rows.append(f"Visual inspection summary from photo: {visual_summary_in}")
        context_rows.append(
            f"Visible abnormalities observed: {', '.join(visual_abnormalities_in) if visual_abnormalities_in else 'None reported'}"
        )
        context_rows.append(
            f"Concerning visual spoilage cues flagged: {'Yes' if visual_concern_in else 'No'}"
        )
    context_lines = "\n".join(context_rows)

    schema = {
        "type": "OBJECT",
        "properties": {
            "visibleConditionSummary": {"type": "STRING"},
            "abnormalities": {"type": "ARRAY", "items": {"type": "STRING"}},
            "hasConcerningVisualCues": {"type": "BOOLEAN"},
            "estimatedFreshnessWindow": {"type": "STRING"},
            "freshnessStatusLabel": {"type": "STRING"},
            "suitabilityStatus": {"type": "STRING"},
            "storageRecommendation": {"type": "STRING"},
            "caloriesEstimate": {"type": "STRING"},
            "nutrients": {
                "type": "OBJECT",
                "properties": {
                    "servingBasis": {"type": "STRING"},
                    "calories": {"type": "INTEGER"},
                    "proteinGrams": {"type": "NUMBER"},
                    "carbsGrams": {"type": "NUMBER"},
                    "fatGrams": {"type": "NUMBER"},
                    "saturatedFatGrams": {"type": "NUMBER"},
                    "fiberGrams": {"type": "NUMBER"},
                    "sugarGrams": {"type": "NUMBER"},
                    "sodiumMg": {"type": "INTEGER"},
                    "vitaminsAndMinerals": {"type": "ARRAY", "items": {"type": "STRING"}},
                },
                "required": [
                    "servingBasis",
                    "calories",
                    "proteinGrams",
                    "carbsGrams",
                    "fatGrams",
                    "saturatedFatGrams",
                    "fiberGrams",
                    "sugarGrams",
                    "sodiumMg",
                    "vitaminsAndMinerals",
                ],
            },
            "medicalGuidance": {
                "type": "ARRAY",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "condition": {"type": "STRING"},
                        "verdict": {"type": "STRING"},
                        "reason": {"type": "STRING"},
                    },
                    "required": ["condition", "verdict", "reason"],
                },
            },
        },
        "required": [
            "visibleConditionSummary",
            "abnormalities",
            "hasConcerningVisualCues",
            "estimatedFreshnessWindow",
            "freshnessStatusLabel",
            "suitabilityStatus",
            "storageRecommendation",
            "caloriesEstimate",
            "nutrients",
            "medicalGuidance",
        ],
    }

    prompt = f"""Perform a concise, factual freshness window estimate, accurate USDA-aligned nutrient estimate, and informational medical-condition suitability check for this food.

Context:
{context_lines}

STRICT SAFETY & ACCURACY RULES:
1. Visible Condition: Report only observable surface traits (color, bruising, wilting, mold-like spots, sliminess). NEVER claim food is guaranteed safe or pathogen-free.
2. Freshness & Suitability: Never give a guaranteed expiry date. If mold, rot, sliminess, or severe spoilage is visible, set hasConcerningVisualCues=true, suitabilityStatus="do_not_recommend", freshnessStatusLabel="Avoid use". For perishable items (dairy, protein, prepared) without dates, prefer "inspect_carefully".
3. Accurate Macros & Calories: Use realistic USDA standard reference values for the stated servingBasis (e.g., "per 100g" or "per 1 medium item"). Ensure calories match Atwater energy (~4*protein + 4*netCarbs + 9*fat), sugarGrams <= carbsGrams, and saturatedFatGrams <= fatGrams. Include 4-6 key vitamins/minerals naturally present in "{confirmed_food_name}".
4. Medical Condition Guidance: For EACH condition listed ({', '.join(conditions)}), specify whether someone managing that condition can typically eat "{confirmed_food_name}" using verdict EXACTLY one of: "Generally compatible", "Eat with caution", or "Generally avoid", plus a clear 1-sentence reason grounded in glycemic load, sugar, sodium, saturated fat, potassium, purines, gluten, or acidity. Never diagnose."""

    if has_precomputed_visual or not image_base64:
        parts: list[dict[str, Any]] = [{"text": prompt}]
    else:
        parts = [
            {"text": prompt},
            {"inlineData": {"mimeType": mime_type or "image/jpeg", "data": image_base64}},
        ]

    parsed = generate_json_with_retry(
        parts=parts,
        response_schema=schema,
        model=NUTRISCAN_AI_MODEL,
        thinking_level="LOW",
        max_completion_tokens=1350,
    )

    if not isinstance(parsed, dict):
        parsed = {}

    abnormalities = [
        str(x).strip()
        for x in (parsed.get("abnormalities") or visual_abnormalities_in)
        if str(x).strip()
    ][:10]
    lowered = " ".join(abnormalities).lower()
    hard_concern = (
        bool(parsed.get("hasConcerningVisualCues"))
        or visual_concern_in
        or bool(re.search(r"mold|mould|fuzz|rot|spoil|slime|decay", lowered))
    )

    raw_suitability = str(parsed.get("suitabilityStatus") or "")
    suitability = (
        "do_not_recommend"
        if raw_suitability == "do_not_recommend"
        else "inspect_carefully"
        if raw_suitability == "inspect_carefully"
        else "suitable_for_use"
    )

    raw_label = str(parsed.get("freshnessStatusLabel") or "")
    label = (
        raw_label
        if raw_label in ("Peak", "Fresh", "Use soon", "Inspect carefully", "Avoid use")
        else "Fresh"
    )

    raw_nutrients = parsed.get("nutrients") if isinstance(parsed.get("nutrients"), dict) else {}
    nutrients = reconcile_macro_calories(
        {
            "servingBasis": str(raw_nutrients.get("servingBasis") or "per 100g"),
            "calories": _to_nonneg_int(raw_nutrients.get("calories"), 0),
            "proteinGrams": _round_one(raw_nutrients.get("proteinGrams")),
            "carbsGrams": _round_one(raw_nutrients.get("carbsGrams")),
            "fatGrams": _round_one(raw_nutrients.get("fatGrams")),
            "saturatedFatGrams": _round_one(raw_nutrients.get("saturatedFatGrams")),
            "fiberGrams": _round_one(raw_nutrients.get("fiberGrams")),
            "sugarGrams": _round_one(raw_nutrients.get("sugarGrams")),
            "sodiumMg": _to_nonneg_int(raw_nutrients.get("sodiumMg"), 0),
            "vitaminsAndMinerals": [
                str(x).strip()
                for x in (raw_nutrients.get("vitaminsAndMinerals") or [])
                if str(x).strip()
            ][:7],
        }
    )

    raw_guidance = parsed.get("medicalGuidance") if isinstance(parsed.get("medicalGuidance"), list) else []
    medical_guidance = []
    for entry in raw_guidance[:10]:
        if isinstance(entry, dict):
            medical_guidance.append(
                {
                    "condition": str(entry.get("condition") or "General Health")[:60],
                    "verdict": _normalize_verdict(entry.get("verdict")),
                    "reason": str(
                        entry.get("reason")
                        or "Discuss individual portion suitability with a qualified healthcare professional."
                    )[:180],
                }
            )
    medical_guidance = enforce_medical_verdict_accuracy(medical_guidance, nutrients)

    uncertainty = evaluate_uncertainty(
        food_name=confirmed_food_name,
        classification_confidence=classification_confidence,
        abnormalities=abnormalities,
        user_context=context,
        min_confidence_threshold=min_conf_threshold,
    )

    if hard_concern:
        suitability = "do_not_recommend"
        label = "Avoid use"
    elif uncertainty["belowConfidenceThreshold"] and suitability == "suitable_for_use":
        suitability = "inspect_carefully"
        label = "Inspect carefully"

    threshold_alerts = evaluate_threshold_alerts(
        nutrients,
        thresholds,
        basis_label=str(nutrients.get("servingBasis") or "per serving"),
    )

    calories_estimate = f"~{nutrients['calories']} kcal {nutrients['servingBasis']}"
    key_nutrients = build_key_nutrients_list(nutrients)
    for alert in threshold_alerts[:3]:
        tag = "Over limit" if alert["status"] == "exceeded" else "Near limit"
        if len(key_nutrients) < 16:
            key_nutrients.append(f"Threshold ({tag}): {alert['detail']}")

    return {
        "visibleCondition": str(
            parsed.get("visibleConditionSummary")
            or visual_summary_in
            or "Surface appearance was reviewed under current lighting conditions."
        )[:500],
        "abnormalities": abnormalities,
        "estimatedFreshness": str(
            parsed.get("estimatedFreshnessWindow")
            or "Quality window depends on refrigeration temperature and handling."
        )[:300],
        "freshnessStatusLabel": label,
        "suitabilityStatus": suitability,
        "confidenceScore": uncertainty["confidenceScore"],
        "uncertaintyLevel": uncertainty["uncertaintyLevel"],
        "belowConfidenceThreshold": uncertainty["belowConfidenceThreshold"],
        "uncertaintyNote": uncertainty["uncertaintyNote"],
        "canDetermine": uncertainty["canDetermine"],
        "cannotDetermine": uncertainty["cannotDetermine"],
        "storageRecommendation": str(
            parsed.get("storageRecommendation")
            or "Store cleanly at appropriate temperature and check aroma and texture before use."
        )[:500],
        "caloriesNote": calories_estimate[:160],
        "nutrients": nutrients,
        "keyNutrients": key_nutrients,
        "medicalGuidance": medical_guidance,
        "thresholdAlerts": threshold_alerts,
        "modelVersion": NUTRISCAN_AI_MODEL,
    }


def check_food_for_condition(
    *,
    food_name: str,
    category: str,
    condition: str,
    key_nutrients: list[str] | None = None,
) -> dict[str, str]:
    nutrient_line = (
        f"Known approximate nutrients: {', '.join(key_nutrients)}."
        if key_nutrients
        else ""
    )
    prompt = (
        f'Provide concise informational nutrition guidance on whether a person managing "{condition}" '
        f'can generally eat "{food_name}" ({normalize_category(category)}).\n'
        f"{nutrient_line}\n"
        'Choose verdict EXACTLY from: "Generally compatible", "Eat with caution", or "Generally avoid".\n'
        "Provide a clear 1-2 sentence explanation referencing the relevant nutrient or dietary factor. "
        "Never diagnose or give medical prescriptions."
    )

    schema = {
        "type": "OBJECT",
        "properties": {
            "condition": {"type": "STRING"},
            "verdict": {"type": "STRING"},
            "reason": {"type": "STRING"},
        },
        "required": ["condition", "verdict", "reason"],
    }

    parsed = generate_json_with_retry(
        parts=[{"text": prompt}],
        response_schema=schema,
        model=NUTRISCAN_AI_MODEL,
        thinking_level="LOW",
        max_completion_tokens=300,
    )
    if not isinstance(parsed, dict):
        parsed = {}

    return {
        "condition": condition.strip()[:60],
        "verdict": _normalize_verdict(parsed.get("verdict")),
        "reason": str(
            parsed.get("reason")
            or "Check portion size and consult your clinician for individualized guidance."
        )[:220],
    }
