"""
Smart Kitchen Recipe Recommendations & Ingredient Substitution Engine — strictly in Python.
Always filters inventory to independently suitable items and enforces deterministic dietary/medical safety.
"""

from __future__ import annotations

from typing import Any

from backend.gemini_client import NUTRISCAN_AI_MODEL, generate_json_with_retry
from backend.services.dietary_compatibility import evaluate_recipe_compatibility


def _to_int(val: Any, min_val: int, max_val: int, fallback: int) -> int:
    try:
        n = int(round(float(val)))
        return min(max_val, max(min_val, n))
    except (TypeError, ValueError):
        return fallback


def recommend_recipes(
    *,
    inventory: list[dict[str, Any]],
    health_priority: int,
    taste_priority: int,
    cook_with_what_i_have: bool,
    profile: dict[str, Any],
    count: int = 3,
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

    priority_items = [
        item
        for item in suitable_items
        if item["latestFreshnessLabel"] in ("Use soon", "Peak")
    ]
    target_count = min(3, max(1, count))

    if suitable_items:
        inventory_text = "\n".join(
            f"- [id:{i['id']}] {i['name']} ({i['quantityAmount']} {i['quantityUnit']}, "
            f"condition: {i['latestFreshnessLabel']}, suitability: suitable_for_use)"
            for i in suitable_items
        )
    else:
        inventory_text = (
            "User inventory is currently empty. Suggest balanced, accessible home recipes "
            "using common staples and mark ingredients as not in inventory."
        )

    attention_text = (
        f"Prioritize these independently suitable items that need attention soon: "
        f"{', '.join(i['name'] for i in priority_items)}."
        if priority_items
        else "Use the user inventory sensibly to minimize waste."
    )

    if profile and profile.get("enabled"):
        dietary_parts = []
        if profile.get("medicalConditions"):
            dietary_parts.append(
                f"STRICT MEDICAL CONDITIONS TO HONOR (ONLY suggest recipes aligned with these): {', '.join(profile['medicalConditions'])}."
            )
        if profile.get("allergies"):
            dietary_parts.append(
                f"STRICTLY EXCLUDE ALLERGENS: {', '.join(profile['allergies'])}."
            )
        if profile.get("intolerances"):
            dietary_parts.append(
                f"STRICTLY EXCLUDE INTOLERANCES: {', '.join(profile['intolerances'])}."
            )
        if profile.get("dietaryPreferences"):
            dietary_parts.append(
                f"STRICT DIETARY PREFERENCES (ONLY suggest matching recipes): {', '.join(profile['dietaryPreferences'])}."
            )
        if profile.get("customRestrictions"):
            dietary_parts.append(
                f"STRICT RESTRICTIONS: {', '.join(profile['customRestrictions'])}."
            )
        if profile.get("healthcareGuidanceNote"):
            dietary_parts.append(
                f"User-entered healthcare guidance note (honor strictly without diagnosing): {profile['healthcareGuidanceNote']}"
            )
        dietary_text = "\n".join(dietary_parts) or "No dietary profile restrictions active."
    else:
        dietary_text = "No dietary profile restrictions active."

    mode_text = (
        "COOK WITH WHAT I HAVE MODE: Rely almost exclusively on the suitable inventory items below plus basic salt/pepper/oil/water."
        if cook_with_what_i_have
        else "You may include 1-3 complementary pantry ingredients if needed, clearly marking them availableInInventory: false."
    )

    prompt = f"""Generate {target_count} structured, practical home recipes tailored to:
- Health Priority: {health_priority}/100
- Taste Priority: {taste_priority}/100
{mode_text}

Suitable Inventory Items:
{inventory_text}

{attention_text}

{dietary_text}

RULES:
- ONLY generate recipes aligned with the user's declared medical conditions, allergies, intolerances, and dietary preferences.
- Keep instructions concise (4-6 clear steps) and realistic per-serving nutrition estimates (including sodiumMg). Never make clinical claims.
- Return a JSON object with a "recipes" array containing exactly {target_count} recipe objects."""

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
                                "fatGrams": {"type": "INTEGER"},
                                "fiberGrams": {"type": "INTEGER"},
                                "sodiumMg": {"type": "INTEGER"},
                                "highlights": {"type": "ARRAY", "items": {"type": "STRING"}},
                                "uncertaintyNote": {"type": "STRING"},
                            },
                            "required": [
                                "calories",
                                "proteinGrams",
                                "carbsGrams",
                                "fatGrams",
                                "fiberGrams",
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
    )
    if isinstance(raw_payload, list):
        raw_list = raw_payload
    elif isinstance(raw_payload, dict):
        if isinstance(raw_payload.get("recipes"), list):
            raw_list = raw_payload["recipes"]
        elif "title" in raw_payload and "ingredients" in raw_payload:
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
            if not matched_id and ing_name:
                low_name = ing_name.lower()
                for inv in suitable_items:
                    inv_low = inv["name"].lower()
                    if inv_low in low_name or low_name in inv_low:
                        matched_id = inv["id"]
                        break
            norm_ings.append(
                {
                    "name": ing_name,
                    "quantity": str(ing.get("quantity") or "to taste"),
                    "availableInInventory": bool(matched_id),
                    "inventoryItemId": matched_id,
                }
            )

        raw_nut = item.get("nutrition") if isinstance(item.get("nutrition"), dict) else {}
        nutrition = {
            "calories": _to_int(raw_nut.get("calories"), 0, 5000, 350),
            "proteinGrams": _to_int(raw_nut.get("proteinGrams"), 0, 500, 18),
            "carbsGrams": _to_int(raw_nut.get("carbsGrams"), 0, 500, 38),
            "fatGrams": _to_int(raw_nut.get("fatGrams"), 0, 500, 14),
            "fiberGrams": _to_int(raw_nut.get("fiberGrams"), 0, 150, 6),
            "sodiumMg": _to_int(raw_nut.get("sodiumMg"), 0, 10000, 0)
            if raw_nut.get("sodiumMg") is not None
            else None,
            "highlights": [str(x) for x in (raw_nut.get("highlights") or [])[:3]]
            or ["Balanced home-cooked estimate"],
            "uncertaintyNote": str(
                raw_nut.get("uncertaintyNote")
                or "Estimated values vary by exact brands, portion sizes, and cooking oils used."
            ),
        }

        title = str(item.get("title") or "Home Kitchen Recipe")[:140]
        compat = evaluate_recipe_compatibility(
            title=title,
            ingredients=norm_ings,
            nutrition=nutrition,
            profile=profile,
        )
        if not compat["isSafeToRecommend"]:
            continue

        warnings = compat["warnings"]
        available_ingredients = [
            f"{i['quantity']} {i['name']}".strip()
            for i in norm_ings
            if i["availableInInventory"]
        ][:20]
        missing_ingredients = [
            f"{i['quantity']} {i['name']}".strip()
            for i in norm_ings
            if not i["availableInInventory"]
        ][:20]
        used_ids = list(
            dict.fromkeys(
                i["inventoryItemId"] for i in norm_ings if i.get("inventoryItemId")
            )
        )[:20]

        allergy_warnings = [f"{w['label']}: {w['detail']}" for w in warnings][:10]
        has_block = any(w["severity"] == "block" for w in warnings)
        has_warn = any(w["severity"] == "warning" for w in warnings)
        compat_status = "blocked" if has_block else "caution" if has_warn else "compatible"

        explanation_parts = [
            str(item.get("wasteAwareNote") or "Built around your suitable inventory"),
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
                "prepMinutes": _to_int(item.get("prepMinutes"), 5, 480, 20),
                "servings": _to_int(item.get("servings"), 1, 24, 2),
                "healthPriorityInput": health_priority,
                "tastePriorityInput": taste_priority,
                "healthMatchScore": _to_int(item.get("healthMatchScore"), 0, 100, health_priority),
                "tasteMatchScore": _to_int(item.get("tasteMatchScore"), 0, 100, taste_priority),
                "calories": nutrition["calories"],
                "proteinGrams": nutrition["proteinGrams"],
                "carbsGrams": nutrition["carbsGrams"],
                "fatGrams": nutrition["fatGrams"],
                "nutritionExplanation": " · ".join(p for p in explanation_parts if p)[:400],
                "availableIngredients": available_ingredients,
                "missingIngredients": missing_ingredients,
                "usedInventoryIds": used_ids,
                "steps": instructions,
                "allergyWarnings": allergy_warnings,
                "compatibilityStatus": compat_status,
            }
        )

    return {
        "recipes": recipes_out,
        "suitableCountUsed": len(suitable_items),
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
