"""
Smart Kitchen Recipe Recommendations & Ingredient Substitution Engine — strictly in Python.
Always filters inventory to independently suitable items, validates macro-calorie accuracy,
calibrates health/taste match scores, and enforces deterministic dietary/medical/threshold filtering.
"""

from __future__ import annotations

import re
from typing import Any

from backend.gemini_client import NUTRISCAN_AI_MODEL, generate_json_with_retry
from backend.services.dietary_compatibility import evaluate_recipe_compatibility
from backend.services.food_intelligence import reconcile_macro_calories
from backend.services.fssai_standards import (
    age_bracket_short_label,
    parse_optional_user_age,
)


def _to_int(val: Any, min_val: int, max_val: int, fallback: int) -> int:
    try:
        n = int(round(float(val)))
        return min(max_val, max(min_val, n))
    except (TypeError, ValueError):
        return fallback


def _ingredient_matches_name(ingredient_name: str, pantry_name: str) -> bool:
    """Word-boundary match so 'oil' does not match 'boiled egg' or 'tea' match 'steak'."""
    ing = ingredient_name.strip().lower()
    pan = pantry_name.strip().lower()
    if not ing or not pan:
        return False
    if ing == pan:
        return True
    if len(pan) >= 3 and re.search(rf"(?<![a-z0-9]){re.escape(pan)}(?:e?s)?(?![a-z0-9])", ing):
        return True
    if len(ing) >= 3 and re.search(rf"(?<![a-z0-9]){re.escape(ing)}(?:e?s)?(?![a-z0-9])", pan):
        return True
    return False


def _format_ingredient_line(quantity: str, name: str) -> str:
    qty = quantity.strip()
    clean_name = name.strip()
    if not qty:
        return clean_name
    if not clean_name:
        return qty
    if _ingredient_matches_name(qty, clean_name):
        return qty

    def _stem(word: str) -> str:
        if len(word) > 4 and word.endswith("es"):
            return word[:-2]
        if len(word) > 3 and word.endswith("s"):
            return word[:-1]
        return word

    qty_stems = {_stem(w) for w in re.findall(r"[a-z]{3,}", qty.lower())}
    name_words = re.findall(r"[a-z]{3,}", clean_name.lower())
    if name_words and _stem(name_words[-1]) in qty_stems:
        return f"{clean_name} ({qty})"
    return f"{qty} {clean_name}".strip()


def calibrate_recipe_scores(
    *,
    ai_health_score: int,
    ai_taste_score: int,
    nutrition: dict[str, Any],
    warnings: list[dict[str, str]],
    available_count: int,
    total_ingredients: int,
    prep_minutes: int,
    profile: dict[str, Any],
    thresholds: dict[str, Any],
    has_on_hand_pool: bool = True,
) -> tuple[int, int]:
    """
    Combines LLM culinary judgement with deterministic nutritional & inventory scoring
    so Health Match and Taste Match numbers reflect actual macros and user thresholds.
    """
    protein_target_meal = max(12.0, float(profile.get("proteinTargetGrams") or 75) / 3.0)
    fiber_target_meal = max(5.0, float(profile.get("fiberTargetGrams") or 28) / 3.0)

    protein = float(nutrition.get("proteinGrams") or 0)
    fiber = float(nutrition.get("fiberGrams") or 0)
    sugar = float(nutrition.get("sugarGrams") or 0)
    sodium = float(nutrition.get("sodiumMg") or 0)
    sat_fat = float(nutrition.get("saturatedFatGrams") or 0)
    calories = float(nutrition.get("calories") or 0)

    max_cal = float(thresholds.get("maxCaloriesPerServing") or profile.get("maxCaloriesPerServing") or 700)
    max_sugar = float(thresholds.get("maxSugarGrams") or profile.get("maxSugarGrams") or 25)
    max_sodium = float(thresholds.get("maxSodiumMg") or profile.get("maxSodiumMg") or 650)
    max_sat_fat = float(thresholds.get("maxSaturatedFatGrams") or profile.get("maxSaturatedFatGrams") or 12)

    det_health = 74.0
    det_health += min(14.0, (protein / protein_target_meal) * 12.0)
    det_health += min(10.0, (fiber / fiber_target_meal) * 9.0)

    if calories > max_cal:
        det_health -= min(18.0, ((calories - max_cal) / max(1.0, max_cal)) * 28.0)
    if sugar > max_sugar:
        det_health -= min(16.0, ((sugar - max_sugar) / max(1.0, max_sugar)) * 24.0)
    if sodium > max_sodium:
        det_health -= min(16.0, ((sodium - max_sodium) / max(1.0, max_sodium)) * 24.0)
    if sat_fat > max_sat_fat:
        det_health -= min(12.0, ((sat_fat - max_sat_fat) / max(1.0, max_sat_fat)) * 20.0)

    warn_count = sum(1 for w in warnings if w.get("severity") == "warning")
    det_health -= warn_count * 6.0

    user_age = parse_optional_user_age(profile.get("age")) if isinstance(profile, dict) else None
    if user_age is not None:
        if user_age >= 65:
            if sodium > 550:
                det_health -= min(8.0, ((sodium - 550.0) / 550.0) * 14.0)
            if sat_fat > 8:
                det_health -= min(6.0, ((sat_fat - 8.0) / 8.0) * 10.0)
            if protein >= 20 and fiber >= 6 and sodium <= 550:
                det_health += 4.0
        elif user_age < 18:
            if sugar > 18:
                det_health -= min(8.0, ((sugar - 18.0) / 18.0) * 12.0)
            if protein >= 18 and sugar <= 12:
                det_health += 4.0

    health_score = _to_int(0.45 * ai_health_score + 0.55 * det_health, 15, 99, ai_health_score)

    if not has_on_hand_pool:
        on_hand_ratio = 0.75
    else:
        on_hand_ratio = (available_count / max(1, total_ingredients)) if total_ingredients > 0 else 0.5
    prep_bonus = 6.0 if prep_minutes <= 30 else 0.0
    variety_bonus = 6.0 if total_ingredients >= 4 else 2.0
    det_taste = 68.0 + on_hand_ratio * 16.0 + prep_bonus + variety_bonus
    taste_score = _to_int(0.60 * ai_taste_score + 0.40 * det_taste, 20, 99, ai_taste_score)

    return health_score, taste_score


def recommend_recipes(
    *,
    inventory: list[dict[str, Any]],
    health_priority: int,
    taste_priority: int,
    cook_with_what_i_have: bool,
    profile: dict[str, Any],
    count: int = 3,
    thresholds: dict[str, Any] | None = None,
    extra_ingredients: list[str] | None = None,
    meal_type: str = "any",
) -> dict[str, Any]:
    suitable_items = [
        {
            "id": str(item.get("id", "")),
            "name": str(item.get("name", "")),
            "category": str(item.get("category", "other")),
            "quantityAmount": str(item.get("quantityAmount", "1")),
            "quantityUnit": str(item.get("quantityUnit") or "item"),
            "latestFreshnessLabel": str(
                item.get("latestFreshnessLabel") or "Suitable for use"
            ),
            "latestSuitability": str(item.get("latestSuitability", "")),
        }
        for item in inventory
        if isinstance(item, dict) and item.get("latestSuitability") == "suitable_for_use"
    ]
    clean_extras = [
        str(x).strip()[:80]
        for x in (extra_ingredients or [])
        if str(x).strip()
    ][:20]
    clean_meal_type = (meal_type or "any").strip().lower()
    if clean_meal_type not in ("any", "breakfast", "lunch", "dinner", "snack"):
        clean_meal_type = "any"

    priority_items = [
        item
        for item in suitable_items
        if item["latestFreshnessLabel"] in ("Use soon", "Peak")
    ]
    target_count = min(3, max(1, count))
    thresh = thresholds if isinstance(thresholds, dict) else {}
    min_match_score = _to_int(thresh.get("minMatchScore"), 0, 95, 0)
    raw_max_prep = thresh.get("maxPrepMinutes")
    max_prep_minutes = (
        _to_int(raw_max_prep, 5, 480, 480)
        if isinstance(raw_max_prep, (int, float)) and raw_max_prep > 0
        else None
    )
    enforce_caps = bool(thresh.get("enforceNutritionCaps", False))
    has_strict_filters = bool(
        profile
        and profile.get("enabled")
        and (
            profile.get("medicalConditions")
            or profile.get("allergies")
            or profile.get("intolerances")
            or profile.get("dietaryPreferences")
            or profile.get("customRestrictions")
        )
    ) or enforce_caps or min_match_score >= 65 or max_prep_minutes is not None
    candidate_count = min(5, target_count + 2) if has_strict_filters else target_count

    on_hand_lines: list[str] = [
        f"- [id:{i['id']}] {i['name']} ({i['quantityAmount']} {i['quantityUnit']}, "
        f"condition: {i['latestFreshnessLabel']}, suitability: suitable_for_use)"
        for i in suitable_items
    ]
    for extra in clean_extras:
        on_hand_lines.append(f"- [extra] {extra} (user on-hand kitchen ingredient)")

    has_on_hand_pool = len(on_hand_lines) > 0
    if on_hand_lines:
        inventory_text = "\n".join(on_hand_lines)
    else:
        inventory_text = (
            "User inventory is currently empty. Suggest balanced, accessible home recipes "
            "using common pantry staples and mark ingredients availableInInventory: false."
        )

    attention_text = (
        f"Prioritize these independently suitable items that need attention soon: "
        f"{', '.join(i['name'] for i in priority_items)}."
        if priority_items
        else "Use the available on-hand ingredients sensibly to minimize waste."
    )

    user_age = parse_optional_user_age(profile.get("age")) if isinstance(profile, dict) else None

    constraint_parts: list[str] = []
    if user_age is not None:
        constraint_parts.append(
            f"USER AGE PROFILE: {user_age} years ({age_bracket_short_label(user_age)}). Tailor portion balance, sodium, added sugar, protein, fiber, and calcium/iron-rich ingredients appropriately for this life stage."
        )
    if profile and profile.get("enabled"):
        if profile.get("medicalConditions"):
            constraint_parts.append(
                f"STRICT MEDICAL CONDITIONS TO HONOR (ONLY suggest recipes aligned with these): {', '.join(profile['medicalConditions'])}."
            )
        if profile.get("allergies"):
            constraint_parts.append(
                f"STRICTLY EXCLUDE ALLERGENS: {', '.join(profile['allergies'])}."
            )
        if profile.get("intolerances"):
            constraint_parts.append(
                f"STRICTLY EXCLUDE INTOLERANCES: {', '.join(profile['intolerances'])}."
            )
        if profile.get("dietaryPreferences"):
            constraint_parts.append(
                f"STRICT DIETARY PREFERENCES (ONLY suggest matching recipes): {', '.join(profile['dietaryPreferences'])}."
            )
        if profile.get("customRestrictions"):
            constraint_parts.append(
                f"STRICT RESTRICTIONS: {', '.join(profile['customRestrictions'])}."
            )
        if profile.get("healthcareGuidanceNote"):
            constraint_parts.append(
                f"User-entered healthcare guidance note (honor strictly without diagnosing): {profile['healthcareGuidanceNote']}"
            )

    merged_caps = {**(profile if isinstance(profile, dict) else {}), **thresh}
    cap_hints: list[str] = []
    if merged_caps.get("maxCaloriesPerServing"):
        cap_hints.append(f"<= {int(merged_caps['maxCaloriesPerServing'])} kcal/serving")
    if merged_caps.get("maxSugarGrams"):
        cap_hints.append(f"<= {int(merged_caps['maxSugarGrams'])}g sugar/serving")
    if merged_caps.get("maxCarbsGrams"):
        cap_hints.append(f"<= {int(merged_caps['maxCarbsGrams'])}g carbs/serving")
    if merged_caps.get("maxSodiumMg"):
        cap_hints.append(f"<= {int(merged_caps['maxSodiumMg'])}mg sodium/serving")
    if merged_caps.get("maxSaturatedFatGrams"):
        cap_hints.append(f"<= {int(merged_caps['maxSaturatedFatGrams'])}g saturated fat/serving")
    if max_prep_minutes:
        cap_hints.append(f"<= {max_prep_minutes} min prep time")
    if cap_hints:
        prefix = "REQUIRED NUTRITIONAL CAPS" if enforce_caps else "TARGET NUTRITIONAL THRESHOLDS"
        constraint_parts.append(f"{prefix}: {', '.join(cap_hints)}.")

    dietary_text = "\n".join(constraint_parts) or "No dietary profile restrictions active."

    if cook_with_what_i_have and has_on_hand_pool:
        mode_text = "COOK WITH WHAT I HAVE MODE: Rely primarily on the on-hand ingredients below plus basic salt/pepper/oil/water."
    elif cook_with_what_i_have and not has_on_hand_pool:
        mode_text = "Suggest quick, healthy home-cooked meals using common everyday kitchen staples."
    else:
        mode_text = "You may include 1-3 complementary pantry ingredients if needed, clearly marking them availableInInventory: false."

    meal_focus_line = (
        f"- Meal Style Focus: {clean_meal_type.title()} dishes\n"
        if clean_meal_type != "any"
        else ""
    )
    match_target_line = (
        f"- Target Match Quality: Design dishes targeting at least {min_match_score}% Health & Taste suitability.\n"
        if min_match_score > 0
        else ""
    )

    prompt = f"""Generate {candidate_count} distinct, practical home recipes tailored to:
- Health Priority: {health_priority}/100
- Taste Priority: {taste_priority}/100
{meal_focus_line}{match_target_line}{mode_text}

On-Hand Ingredients:
{inventory_text}

{attention_text}

{dietary_text}

RULES:
- ONLY generate recipes aligned with the user's declared medical conditions, allergies, intolerances, dietary preferences, and nutritional thresholds.
- Provide accurate per-serving USDA-aligned nutrition (calories matching 4*protein + 4*netCarbs + 9*fat, sugarGrams, saturatedFatGrams, fiberGrams, sodiumMg).
- Keep ingredients focused (5-9 items) and instructions concise (3-5 clear steps) so every recipe is complete. Never make clinical claims.
- Return a JSON object with a "recipes" array containing {candidate_count} complete recipe objects."""

    schema = {
        "type": "OBJECT",
        "properties": {
            "recipes": {
                "type": "ARRAY",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "title": {"type": "STRING"},
                        "prepMinutes": {"type": "INTEGER"},
                        "servings": {"type": "INTEGER"},
                        "healthMatchScore": {"type": "INTEGER"},
                        "tasteMatchScore": {"type": "INTEGER"},
                        "wasteAwareNote": {"type": "STRING"},
                        "ingredients": {
                            "type": "ARRAY",
                            "items": {
                                "type": "OBJECT",
                                "properties": {
                                    "name": {"type": "STRING"},
                                    "quantity": {"type": "STRING"},
                                    "availableInInventory": {"type": "BOOLEAN"},
                                    "inventoryItemId": {"type": "STRING"},
                                },
                                "required": ["name", "quantity", "availableInInventory"],
                            },
                        },
                        "instructions": {"type": "ARRAY", "items": {"type": "STRING"}},
                        "nutrition": {
                            "type": "OBJECT",
                            "properties": {
                                "calories": {"type": "INTEGER"},
                                "proteinGrams": {"type": "INTEGER"},
                                "carbsGrams": {"type": "INTEGER"},
                                "sugarGrams": {"type": "INTEGER"},
                                "fatGrams": {"type": "INTEGER"},
                                "saturatedFatGrams": {"type": "INTEGER"},
                                "fiberGrams": {"type": "INTEGER"},
                                "sodiumMg": {"type": "INTEGER"},
                                "highlights": {"type": "ARRAY", "items": {"type": "STRING"}},
                                "uncertaintyNote": {"type": "STRING"},
                            },
                            "required": [
                                "calories",
                                "proteinGrams",
                                "carbsGrams",
                                "sugarGrams",
                                "fatGrams",
                                "saturatedFatGrams",
                                "fiberGrams",
                                "sodiumMg",
                                "highlights",
                                "uncertaintyNote",
                            ],
                        },
                    },
                    "required": [
                        "title",
                        "prepMinutes",
                        "servings",
                        "healthMatchScore",
                        "tasteMatchScore",
                        "wasteAwareNote",
                        "ingredients",
                        "instructions",
                        "nutrition",
                    ],
                },
            }
        },
        "required": ["recipes"],
    }

    raw_payload = generate_json_with_retry(
        parts=[{"text": prompt}],
        response_schema=schema,
        model=NUTRISCAN_AI_MODEL,
        thinking_level="LOW",
        max_completion_tokens=4096,
    )
    if isinstance(raw_payload, list):
        raw_list = raw_payload
    elif isinstance(raw_payload, dict):
        if isinstance(raw_payload.get("recipes"), list):
            raw_list = raw_payload["recipes"]
        elif (
            "title" in raw_payload
            and "ingredients" in raw_payload
            and isinstance(raw_payload.get("nutrition"), dict)
            and isinstance(raw_payload.get("instructions"), list)
        ):
            raw_list = [raw_payload]
        else:
            raw_list = next(
                (v for v in raw_payload.values() if isinstance(v, list)),
                [],
            )
    else:
        raw_list = []

    suitable_id_set = {i["id"] for i in suitable_items}
    recipes_out: list[dict[str, Any]] = []
    rejected_by_safety = 0
    rejected_by_threshold = 0

    weight_total = max(1, health_priority + taste_priority)

    for item in raw_list:
        if not isinstance(item, dict):
            continue
        raw_ings = item.get("ingredients") if isinstance(item.get("ingredients"), list) else []
        norm_ings: list[dict[str, Any]] = []
        for ing in raw_ings:
            if not isinstance(ing, dict):
                continue
            ing_name = str(ing.get("name") or "Ingredient")
            inv_id = ing.get("inventoryItemId")
            matched_id = inv_id if isinstance(inv_id, str) and inv_id in suitable_id_set else None
            matched_extra = False
            if not matched_id and ing_name:
                for inv in suitable_items:
                    if _ingredient_matches_name(ing_name, inv["name"]):
                        matched_id = inv["id"]
                        break
            if not matched_id and ing_name and clean_extras:
                for extra in clean_extras:
                    if _ingredient_matches_name(ing_name, extra):
                        matched_extra = True
                        break
            norm_ings.append(
                {
                    "name": ing_name,
                    "quantity": str(ing.get("quantity") or "to taste"),
                    "availableInInventory": bool(matched_id or matched_extra),
                    "inventoryItemId": matched_id,
                }
            )

        raw_nut = item.get("nutrition") if isinstance(item.get("nutrition"), dict) else None
        raw_steps = [
            str(s).strip()
            for s in (item.get("instructions") or [])
            if str(s).strip()
        ]
        # Skip truncated stub objects that lost nutrition or cooking steps
        if not raw_nut or raw_nut.get("calories") is None or not raw_steps:
            continue
        nutrition = reconcile_macro_calories(
            {
                "calories": _to_int(raw_nut.get("calories"), 0, 5000, 350),
                "proteinGrams": _to_int(raw_nut.get("proteinGrams"), 0, 500, 18),
                "carbsGrams": _to_int(raw_nut.get("carbsGrams"), 0, 500, 38),
                "sugarGrams": _to_int(raw_nut.get("sugarGrams"), 0, 300, 5),
                "fatGrams": _to_int(raw_nut.get("fatGrams"), 0, 500, 14),
                "saturatedFatGrams": _to_int(raw_nut.get("saturatedFatGrams"), 0, 200, 4),
                "fiberGrams": _to_int(raw_nut.get("fiberGrams"), 0, 150, 6),
                "sodiumMg": _to_int(raw_nut.get("sodiumMg"), 0, 10000, 350),
                "highlights": [str(x) for x in (raw_nut.get("highlights") or [])[:3]]
                or ["Balanced home-cooked estimate"],
                "uncertaintyNote": str(
                    raw_nut.get("uncertaintyNote")
                    or "Estimated values vary by exact brands, portion sizes, and cooking oils used."
                ),
            }
        )
        # Keep integer macro values aligned with Firestore schema
        for macro_key in ("calories", "proteinGrams", "carbsGrams", "sugarGrams", "fatGrams", "saturatedFatGrams", "fiberGrams", "sodiumMg"):
            nutrition[macro_key] = int(round(float(nutrition.get(macro_key) or 0)))

        title = str(item.get("title") or "Home Kitchen Recipe")[:140]
        compat = evaluate_recipe_compatibility(
            title=title,
            ingredients=norm_ings,
            nutrition=nutrition,
            profile=profile,
            thresholds=thresh,
            strict_thresholds=enforce_caps,
        )
        if not compat["isSafeToRecommend"]:
            rejected_by_safety += 1
            continue

        prep_minutes = _to_int(item.get("prepMinutes"), 5, 480, 20)
        if max_prep_minutes is not None and prep_minutes > max_prep_minutes:
            rejected_by_threshold += 1
            continue

        warnings = compat["warnings"]
        available_ingredients = [
            _format_ingredient_line(i["quantity"], i["name"])
            for i in norm_ings
            if i["availableInInventory"]
        ][:20]
        missing_ingredients = [
            _format_ingredient_line(i["quantity"], i["name"])
            for i in norm_ings
            if not i["availableInInventory"]
        ][:20]
        used_ids = list(
            dict.fromkeys(
                i["inventoryItemId"] for i in norm_ings if i.get("inventoryItemId")
            )
        )[:20]

        calibrated_health, calibrated_taste = calibrate_recipe_scores(
            ai_health_score=_to_int(item.get("healthMatchScore"), 0, 100, health_priority),
            ai_taste_score=_to_int(item.get("tasteMatchScore"), 0, 100, taste_priority),
            nutrition=nutrition,
            warnings=warnings,
            available_count=len(available_ingredients),
            total_ingredients=len(norm_ings),
            prep_minutes=prep_minutes,
            profile=profile if isinstance(profile, dict) else {},
            thresholds=thresh,
            has_on_hand_pool=has_on_hand_pool,
        )
        overall_match = int(
            round((calibrated_health * health_priority + calibrated_taste * taste_priority) / weight_total)
        )
        if overall_match < min_match_score:
            rejected_by_threshold += 1
            continue

        allergy_warnings = [f"{w['label']}: {w['detail']}" for w in warnings][:10]
        has_block = any(w["severity"] == "block" for w in warnings)
        has_warn = any(w["severity"] == "warning" for w in warnings)
        compat_status = "blocked" if has_block else "caution" if has_warn else "compatible"

        explanation_parts = [
            f"Age {user_age} tailored" if user_age is not None else "",
            str(item.get("wasteAwareNote") or "Built around your on-hand ingredients"),
            *nutrition["highlights"],
            nutrition["uncertaintyNote"],
        ]

        instructions = [
            str(s).strip()
            for s in (item.get("instructions") or [])
            if str(s).strip()
        ][:20] or ["Prepare ingredients and cook thoroughly until done."]

        recipes_out.append(
            {
                "title": title,
                "prepMinutes": prep_minutes,
                "servings": _to_int(item.get("servings"), 1, 24, 2),
                "healthPriorityInput": health_priority,
                "tastePriorityInput": taste_priority,
                "healthMatchScore": calibrated_health,
                "tasteMatchScore": calibrated_taste,
                "overallMatchScore": overall_match,
                "calories": nutrition["calories"],
                "proteinGrams": nutrition["proteinGrams"],
                "carbsGrams": nutrition["carbsGrams"],
                "fatGrams": nutrition["fatGrams"],
                "fiberGrams": nutrition["fiberGrams"],
                "sugarGrams": nutrition["sugarGrams"],
                "sodiumMg": nutrition["sodiumMg"],
                "saturatedFatGrams": nutrition["saturatedFatGrams"],
                "nutritionExplanation": " · ".join(p for p in explanation_parts if p)[:400],
                "availableIngredients": available_ingredients,
                "missingIngredients": missing_ingredients,
                "usedInventoryIds": used_ids,
                "steps": instructions,
                "allergyWarnings": allergy_warnings,
                "compatibilityStatus": compat_status,
            }
        )

    recipes_out.sort(key=lambda r: r.get("overallMatchScore", 0), reverse=True)
    selected = recipes_out[:target_count]

    return {
        "recipes": selected,
        "suitableCountUsed": len(suitable_items),
        "rejectedBySafetyCount": rejected_by_safety,
        "rejectedByThresholdCount": rejected_by_threshold,
    }


def suggest_substitutions(
    *,
    recipe_title: str,
    ingredient_name: str,
    inventory: list[dict[str, Any]],
    profile: dict[str, Any],
) -> dict[str, Any]:
    suitable_names = [
        str(i.get("name", ""))
        for i in inventory
        if isinstance(i, dict) and i.get("latestSuitability") == "suitable_for_use" and i.get("name")
    ]

    exclusions: list[str] = []
    if profile and profile.get("enabled"):
        if profile.get("allergies"):
            exclusions.append(f"STRICTLY EXCLUDE ALLERGENS: {', '.join(profile['allergies'])}.")
        if profile.get("medicalConditions"):
            exclusions.append(f"HONOR MEDICAL CONDITIONS: {', '.join(profile['medicalConditions'])}.")
        if profile.get("dietaryPreferences"):
            exclusions.append(f"HONOR PREFERENCES: {', '.join(profile['dietaryPreferences'])}.")

    prompt = (
        f'Suggest 3 practical culinary substitutions for "{ingredient_name}" in "{recipe_title}".\n'
        f"Available suitable items in user inventory: {', '.join(suitable_names) if suitable_names else 'None'}.\n"
        f"{' '.join(exclusions)}\n"
        "Provide exact substitution ratio and a concise nutritional property note (never make medical claims)."
    )

    schema = {
        "type": "OBJECT",
        "properties": {
            "substitutions": {
                "type": "ARRAY",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "substitute": {"type": "STRING"},
                        "ratio": {"type": "STRING"},
                        "inInventory": {"type": "BOOLEAN"},
                        "nutritionNote": {"type": "STRING"},
                    },
                    "required": ["substitute", "ratio", "inInventory", "nutritionNote"],
                },
            }
        },
        "required": ["substitutions"],
    }

    parsed = generate_json_with_retry(
        parts=[{"text": prompt}],
        response_schema=schema,
        model=NUTRISCAN_AI_MODEL,
        thinking_level="LOW",
    )
    raw_subs = (
        parsed.get("substitutions")
        if isinstance(parsed, dict) and isinstance(parsed.get("substitutions"), list)
        else []
    )

    safe_subs = []
    for sub in raw_subs:
        if not isinstance(sub, dict):
            continue
        sub_name = str(sub.get("substitute") or "").strip()
        if not sub_name:
            continue
        check = evaluate_recipe_compatibility(
            title=recipe_title,
            ingredients=[{"name": sub_name, "quantity": "", "availableInInventory": False}],
            nutrition={"calories": 0, "proteinGrams": 0, "carbsGrams": 0, "fatGrams": 0, "fiberGrams": 0},
            profile=profile,
        )
        if not check["isSafeToRecommend"]:
            continue
        safe_subs.append(
            {
                "substitute": sub_name,
                "ratio": str(sub.get("ratio") or "1:1"),
                "inInventory": any(n.lower() in sub_name.lower() for n in suitable_names),
                "nutritionNote": str(sub.get("nutritionNote") or "Practical kitchen alternative."),
            }
        )

    return {
        "ingredient": ingredient_name,
        "substitutions": safe_subs,
    }
