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


VALID_STORAGE_LOCATIONS = {
    "Fridge",
    "Crisper Drawer",
    "Freezer",
    "Pantry",
    "Countertop",
    "Cool Dark Shelf",
}


def _normalize_storage_location(value: Any, category: str) -> str:
    raw = str(value or "").strip()
    for loc in VALID_STORAGE_LOCATIONS:
        if loc.lower() == raw.lower():
            return loc
    if category == "produce":
        return "Crisper Drawer"
    if category in ("pantry", "bakery"):
        return "Pantry"
    return "Fridge"


def _normalize_detected_items(
    raw_items: Any,
    *,
    fallback_name: str,
    fallback_category: str,
    fallback_storage: str,
    fallback_qty: float,
    fallback_unit: str,
    fallback_conf: int,
    is_food: bool,
) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    items: list[dict[str, Any]] = []
    seen_names: set[str] = set()

    if isinstance(raw_items, list):
        for entry in raw_items[:10]:
            if not isinstance(entry, dict):
                continue
            name = str(entry.get("name") or "").strip()[:100]
            if not name:
                continue
            key = name.lower()
            if key in seen_names:
                continue
            seen_names.add(key)

            cat = normalize_category(entry.get("category") or fallback_category)
            storage = _normalize_storage_location(
                entry.get("suggestedStorageLocation"), cat
            )
            try:
                qty = float(entry.get("quantityAmount") or 1)
                if qty <= 0:
                    qty = 1.0
            except (TypeError, ValueError):
                qty = 1.0
            qty_clean = round(qty, 2)
            qty_unit = str(entry.get("quantityUnit") or "serving").strip()[:32] or "serving"
            portion = str(
                entry.get("estimatedPortion")
                or f"{int(qty_clean) if qty_clean.is_integer() else qty_clean} {qty_unit}"
            ).strip()[:80]

            macros = reconcile_macro_calories(
                {
                    "calories": _to_nonneg_int(entry.get("calories"), 0),
                    "proteinGrams": _round_one(entry.get("proteinGrams")),
                    "carbsGrams": _round_one(entry.get("carbsGrams")),
                    "fatGrams": _round_one(entry.get("fatGrams")),
                    "fiberGrams": _round_one(entry.get("fiberGrams")),
                    "sugarGrams": _round_one(entry.get("sugarGrams")),
                    "sodiumMg": _to_nonneg_int(entry.get("sodiumMg"), 0),
                }
            )
            items.append(
                {
                    "name": name,
                    "category": cat,
                    "estimatedPortion": portion,
                    "quantityAmount": qty_clean,
                    "quantityUnit": qty_unit,
                    "suggestedStorageLocation": storage,
                    "calories": int(macros["calories"]),
                    "proteinGrams": float(macros["proteinGrams"]),
                    "carbsGrams": float(macros["carbsGrams"]),
                    "fatGrams": float(macros["fatGrams"]),
                    "fiberGrams": float(macros["fiberGrams"]),
                    "sugarGrams": float(macros["sugarGrams"]),
                    "sodiumMg": int(macros["sodiumMg"]),
                    "confidence": min(
                        100, max(0, _to_nonneg_int(entry.get("confidence"), fallback_conf))
                    ),
                    "visibleCues": str(
                        entry.get("visibleCues")
                        or "Visibly distinct item with no severe blemishes noted."
                    ).strip()[:160],
                }
            )

    if not items and is_food and fallback_name and fallback_name != "Unidentified item":
        items.append(
            {
                "name": fallback_name,
                "category": fallback_category,
                "estimatedPortion": f"{int(fallback_qty) if float(fallback_qty).is_integer() else fallback_qty} {fallback_unit}",
                "quantityAmount": round(float(fallback_qty), 2),
                "quantityUnit": fallback_unit,
                "suggestedStorageLocation": fallback_storage,
                "calories": 0,
                "proteinGrams": 0.0,
                "carbsGrams": 0.0,
                "fatGrams": 0.0,
                "fiberGrams": 0.0,
                "sugarGrams": 0.0,
                "sodiumMg": 0,
                "confidence": fallback_conf,
                "visibleCues": "Primary detected food item.",
            }
        )

    totals = {
        "calories": sum(i["calories"] for i in items),
        "proteinGrams": round(sum(i["proteinGrams"] for i in items), 1),
        "carbsGrams": round(sum(i["carbsGrams"] for i in items), 1),
        "fatGrams": round(sum(i["fatGrams"] for i in items), 1),
        "fiberGrams": round(sum(i["fiberGrams"] for i in items), 1),
        "sugarGrams": round(sum(i["sugarGrams"] for i in items), 1),
        "sodiumMg": sum(i["sodiumMg"] for i in items),
    }
    return items, totals


def classify_food(
    image_base64: str | None = None,
    mime_type: str | None = None,
    hint: str | None = None,
) -> dict[str, Any]:
    clean_hint = str(hint or "").strip()[:240]
    has_image = bool(image_base64 and mime_type)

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
            "detectedItems": {
                "type": "ARRAY",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "name": {"type": "STRING"},
                        "category": {"type": "STRING"},
                        "estimatedPortion": {"type": "STRING"},
                        "quantityAmount": {"type": "NUMBER"},
                        "quantityUnit": {"type": "STRING"},
                        "suggestedStorageLocation": {"type": "STRING"},
                        "calories": {"type": "INTEGER"},
                        "proteinGrams": {"type": "NUMBER"},
                        "carbsGrams": {"type": "NUMBER"},
                        "fatGrams": {"type": "NUMBER"},
                        "fiberGrams": {"type": "NUMBER"},
                        "sugarGrams": {"type": "NUMBER"},
                        "sodiumMg": {"type": "INTEGER"},
                        "confidence": {"type": "INTEGER"},
                        "visibleCues": {"type": "STRING"},
                    },
                    "required": [
                        "name",
                        "category",
                        "estimatedPortion",
                        "quantityAmount",
                        "quantityUnit",
                        "suggestedStorageLocation",
                        "calories",
                        "proteinGrams",
                        "carbsGrams",
                        "fatGrams",
                        "fiberGrams",
                        "sugarGrams",
                        "sodiumMg",
                        "confidence",
                        "visibleCues",
                    ],
                },
            },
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
            "detectedItems",
        ],
    }

    hint_block = (
        f'\nUser note / dish hint: "{clean_hint}". Incorporate this context accurately.'
        if clean_hint
        else ""
    )

    if has_image:
        instruction = (
            "Inspect this food photograph carefully (especially unpackaged meals, cooked plates, bowls, fresh produce, street food, baked goods, drinks, and raw ingredients). "
            "Detect EVERY distinct visible food item in the photo (up to 8 items) inside `detectedItems` with realistic portion and USDA-aligned macro estimates for each item! "
            "For example, a dinner plate with grilled chicken, broccoli, and brown rice MUST list all 3 items separately in `detectedItems` AND set `detectedName` to a concise combined meal title like 'Grilled Chicken, Broccoli & Brown Rice Plate'. "
            "For a single item (like a red apple or loaf of bread), put that 1 item in `detectedItems` and set `detectedName` to its specific name. "
            "Only set isFoodDetected=false if the image genuinely contains NO food, drink, or edible ingredients whatsoever."
            f"{hint_block}\n"
            "Pick category values strictly from: produce, dairy, bakery, protein, pantry, prepared, beverage, other. "
            "Pick suggestedStorageLocation strictly from: Fridge, Crisper Drawer, Freezer, Pantry, Countertop, Cool Dark Shelf. "
            "In visibleConditionSummary, concisely report observable surface traits (color, browning/sear, ripeness, bruising, wilting, spots, mold-like fuzz, sliminess). "
            "List visible blemishes/spoilage cues in abnormalities (or empty array if none), and set hasConcerningVisualCues=true only if mold, rot, sliminess, or clear spoilage is visible."
        )
        parts: list[dict[str, Any]] = [
            {"text": instruction},
            {"inlineData": {"mimeType": mime_type, "data": image_base64}},
        ]
    else:
        instruction = (
            f'Parse this user-described unpackaged food or homemade meal into distinct food items: "{clean_hint}". '
            "Split compound meals into individual items inside `detectedItems` (up to 8 items) with realistic USDA-aligned portions and macros, and set `detectedName` to the concise meal/food title. "
            "Set isFoodDetected=true unless the text clearly is not food. "
            "Pick category values from: produce, dairy, bakery, protein, pantry, prepared, beverage, other. "
            "Pick suggestedStorageLocation from: Fridge, Crisper Drawer, Freezer, Pantry, Countertop, Cool Dark Shelf. "
            "Set visibleConditionSummary to explain that this assessment is based on user description without a photograph."
        )
        parts = [{"text": instruction}]

    parsed = generate_json_with_retry(
        parts=parts,
        response_schema=schema,
        model=NUTRISCAN_AI_MODEL,
        thinking_level="LOW",
        max_completion_tokens=1600,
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
        or (
            "Surface appearance was reviewed under current lighting conditions."
            if has_image
            else "No photograph supplied; assessment relies on your entered description."
        )
    )[:400]
    lowered_abn = " ".join(abnormalities).lower()
    has_concerning = bool(parsed.get("hasConcerningVisualCues")) or bool(
        re.search(r"mold|mould|fuzz|rot|spoil|slime|decay", lowered_abn)
    )

    detected_category = normalize_category(parsed.get("detectedCategory"))
    detected_name = str(
        parsed.get("detectedName") or clean_hint or "Unidentified item"
    )[:120]
    confidence = min(
        100, max(0, _to_nonneg_int(parsed.get("classificationConfidence"), 72 if clean_hint else 50))
    )
    storage_loc = _normalize_storage_location(
        parsed.get("suggestedStorageLocation"), detected_category
    )
    qty_unit = str(parsed.get("suggestedQuantityUnit") or "serving")[:32]
    is_food = bool(parsed.get("isFoodDetected")) or bool(
        isinstance(parsed.get("detectedItems"), list) and len(parsed["detectedItems"]) > 0
    )

    detected_items, meal_totals = _normalize_detected_items(
        parsed.get("detectedItems"),
        fallback_name=detected_name,
        fallback_category=detected_category,
        fallback_storage=storage_loc,
        fallback_qty=qty_num,
        fallback_unit=qty_unit,
        fallback_conf=confidence,
        is_food=is_food,
    )

    if detected_items and detected_name in ("Unidentified item", "Food", "Meal", "Dish", "Plate"):
        detected_name = (
            ", ".join(i["name"] for i in detected_items[:3])[:120]
            if len(detected_items) > 1
            else detected_items[0]["name"]
        )

    return {
        "isFoodDetected": is_food,
        "detectedName": detected_name,
        "detectedCategory": detected_category,
        "alternativeCandidates": [str(x) for x in alternatives[:3]]
        if isinstance(alternatives, list)
        else [],
        "classificationConfidence": confidence,
        "suggestedStorageLocation": storage_loc,
        "suggestedQuantityAmount": qty_num,
        "suggestedQuantityUnit": qty_unit,
        "clarifyingQuestions": [str(x) for x in questions[:3]]
        if isinstance(questions, list) and questions
        else ["When was this food prepared or purchased?", "How has it been stored?"],
        "visualInspection": {
            "visibleConditionSummary": visible_summary,
            "abnormalities": abnormalities,
            "hasConcerningVisualCues": has_concerning,
        },
        "detectedItems": detected_items,
        "mealTotals": meal_totals,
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
    detected_items: list[dict[str, Any]] | None = None,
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

    clean_items = [
        it
        for it in (detected_items or [])
        if isinstance(it, dict) and str(it.get("name") or "").strip()
    ][:10]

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
    if clean_items:
        item_lines = [
            f"{str(it.get('name')).strip()} ({str(it.get('estimatedPortion') or '1 serving').strip()}, ~{_to_nonneg_int(it.get('calories'), 0)} kcal)"
            for it in clean_items
        ]
        context_rows.append(f"Detected plate/food components: {'; '.join(item_lines)}")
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
    if len(clean_items) > 1:
        for it in clean_items[:6]:
            it_name = str(it.get("name") or "").strip()
            it_portion = str(it.get("estimatedPortion") or "serving").strip()
            it_cal = _to_nonneg_int(it.get("calories"), 0)
            it_p = _round_one(it.get("proteinGrams"))
            it_c = _round_one(it.get("carbsGrams"))
            it_f = _round_one(it.get("fatGrams"))
            if it_name and len(key_nutrients) < 18:
                key_nutrients.append(
                    f"Item ({it_name}): {it_portion} · ~{it_cal} kcal ({it_p}g P / {it_c}g C / {it_f}g F)"
                )
    for alert in threshold_alerts[:3]:
        tag = "Over limit" if alert["status"] == "exceeded" else "Near limit"
        if len(key_nutrients) < 20:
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
