"""
Packaged Food Barcode Lookup & Nutrition Intelligence — strictly in Python.

Fetches real packaged product data from Open Food Facts (world.openfoodfacts.org)
using validated numeric GTIN/EAN/UPC barcodes, normalizes nutrition facts,
ingredients, allergens, Nutri-Score, NOVA processing group, and enriches with
fast Groq medical-condition suitability notes when configured.
"""

from __future__ import annotations

import json
import re
import ssl
import urllib.error
import urllib.request
from typing import Any

from backend.gemini_client import (
    NUTRISCAN_AI_MODEL,
    GeminiServiceError,
    generate_json_with_retry,
    is_ai_key_configured,
)
from backend.services.food_intelligence import (
    DEFAULT_MEDICAL_CONDITIONS,
    _normalize_verdict,
    normalize_category,
)

BARCODE_RE = re.compile(r"^\d{6,14}$")
OPEN_FOOD_FACTS_FIELDS = ",".join(
    [
        "code",
        "product_name",
        "product_name_en",
        "generic_name",
        "brands",
        "quantity",
        "serving_size",
        "categories_tags",
        "categories",
        "ingredients_text",
        "ingredients_text_en",
        "allergens_tags",
        "allergens",
        "traces_tags",
        "traces",
        "additives_tags",
        "nutriments",
        "nutriscore_grade",
        "nova_group",
        "ecoscore_grade",
        "nutrient_levels",
        "labels_tags",
        "packaging",
        "countries",
        "stores",
        "image_front_small_url",
        "image_front_url",
        "image_url",
    ]
)

NOVA_LABELS: dict[int, str] = {
    1: "Unprocessed or minimally processed foods",
    2: "Processed culinary ingredients",
    3: "Processed foods",
    4: "Ultra-processed food and drink products",
}

_SSL_CONTEXT = ssl.create_default_context()


class BarcodeNotFoundError(Exception):
    pass


def clean_barcode(raw: Any) -> str:
    digits = re.sub(r"[\s\-]+", "", str(raw or "").strip())
    if not BARCODE_RE.match(digits):
        raise ValueError("Please provide a valid 6 to 14 digit product barcode (EAN/UPC).")
    return digits


def _safe_float(val: Any) -> float | None:
    if val is None or val == "":
        return None
    try:
        n = float(val)
        if n < 0 or n != n:  # reject NaN/negative
            return None
        return round(n, 2)
    except (TypeError, ValueError):
        return None


def _clean_tag(tag: str) -> str:
    cleaned = str(tag or "").strip()
    if ":" in cleaned:
        cleaned = cleaned.split(":", 1)[1]
    cleaned = cleaned.replace("-", " ").replace("_", " ").strip()
    return cleaned.title() if cleaned else ""


def _clean_tag_list(raw_tags: Any, fallback_csv: str = "", limit: int = 16) -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    if isinstance(raw_tags, list):
        for t in raw_tags:
            label = _clean_tag(str(t))
            if label and label.lower() not in seen:
                seen.add(label.lower())
                out.append(label)
    if not out and fallback_csv:
        for piece in str(fallback_csv).split(","):
            label = _clean_tag(piece)
            if label and label.lower() not in seen:
                seen.add(label.lower())
                out.append(label)
    return out[:limit]


def _has_word(text: str, words: tuple[str, ...]) -> bool:
    pattern = r"\b(?:" + "|".join(re.escape(w) for w in words) + r")s?\b"
    return bool(re.search(pattern, text))


def _infer_category(categories_tags: list[str], categories_str: str, product_name: str) -> tuple[str, str]:
    joined = re.sub(r"[-_:/]+", " ", " ".join([*categories_tags, categories_str, product_name]).lower())
    if _has_word(joined, ("spread", "jam", "chocolate", "snack", "chip", "cereal", "pasta", "rice", "sauce", "oil", "candy", "cracker", "spice", "flour", "sugar", "nut", "confectionery")):
        return "pantry", "Pantry"
    if _has_word(joined, ("beverage", "drink", "juice", "soda", "water", "tea", "coffee", "cola", "energy drink", "smoothie")):
        return "beverage", "Fridge"
    if _has_word(joined, ("dairy", "milk", "yogurt", "yoghurt", "cheese", "butter", "cream", "egg", "kefir")):
        return "dairy", "Fridge"
    if _has_word(joined, ("bread", "bakery", "pastry", "biscuit", "cookie", "cake", "croissant", "muffin", "bun")):
        return "bakery", "Pantry"
    if _has_word(joined, ("meat", "poultry", "chicken", "beef", "pork", "fish", "seafood", "tofu", "sausage", "ham", "tuna")):
        return "protein", "Fridge"
    if _has_word(joined, ("fruit", "vegetable", "salad", "produce", "berry", "apple", "banana", "spinach")):
        return "produce", "Crisper Drawer"
    if _has_word(joined, ("meal", "pizza", "sandwich", "soup", "ready meal", "frozen meal", "noodle")):
        return "prepared", "Fridge"
    return "pantry", "Pantry"


def _safe_https_url(raw: Any) -> str | None:
    s = str(raw or "").strip()
    if s.startswith("https://") and len(s) < 500:
        return s
    return None


def _fetch_open_food_facts(barcode: str) -> dict[str, Any]:
    url = (
        f"https://world.openfoodfacts.org/api/v2/product/{barcode}.json"
        f"?fields={OPEN_FOOD_FACTS_FIELDS}"
    )
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "NutriScan/1.0 (https://nutriscan.brainsmiths.in; krishangxd@gmail.com)",
            "Accept": "application/json",
        },
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=12.0, context=_SSL_CONTEXT) as resp:
            raw_bytes = resp.read()
            data = json.loads(raw_bytes.decode("utf-8", errors="replace"))
    except urllib.error.HTTPError as exc:
        if exc.code == 404:
            raise BarcodeNotFoundError(
                f"No packaged product was found for barcode {barcode}. Check the digits or scan the food photo instead."
            )
        raise RuntimeError(f"Open Food Facts lookup failed (HTTP {exc.code}). Please try again.")
    except (urllib.error.URLError, TimeoutError, OSError):
        raise RuntimeError(
            "Could not reach the packaged food barcode database right now. Please try again in a moment."
        )

    if not isinstance(data, dict) or data.get("status") != 1 or not isinstance(data.get("product"), dict):
        raise BarcodeNotFoundError(
            f"Barcode {barcode} is not yet listed in Open Food Facts. You can still scan the product with Photo Scan."
        )
    return data["product"]


def _extract_nutrients(nutriments: dict[str, Any], suffix: str) -> dict[str, Any]:
    kcal = _safe_float(nutriments.get(f"energy-kcal{suffix}"))
    if kcal is None:
        kj = _safe_float(nutriments.get(f"energy-kj{suffix}") or nutriments.get(f"energy{suffix}"))
        if kj is not None:
            # Convert kJ to kcal when energy-kcal is missing
            kcal = round(kj / 4.184, 1) if kj > 30 else round(kj, 1)

    sodium_g = _safe_float(nutriments.get(f"sodium{suffix}"))
    salt_g = _safe_float(nutriments.get(f"salt{suffix}"))
    if sodium_g is None and salt_g is not None:
        sodium_g = round(salt_g / 2.5, 4)
    if salt_g is None and sodium_g is not None:
        salt_g = round(sodium_g * 2.5, 2)

    return {
        "calories": int(round(kcal)) if kcal is not None else 0,
        "proteinGrams": round(_safe_float(nutriments.get(f"proteins{suffix}")) or 0.0, 1),
        "carbsGrams": round(_safe_float(nutriments.get(f"carbohydrates{suffix}")) or 0.0, 1),
        "sugarGrams": round(_safe_float(nutriments.get(f"sugars{suffix}")) or 0.0, 1),
        "fatGrams": round(_safe_float(nutriments.get(f"fat{suffix}")) or 0.0, 1),
        "saturatedFatGrams": round(_safe_float(nutriments.get(f"saturated-fat{suffix}")) or 0.0, 1),
        "fiberGrams": round(_safe_float(nutriments.get(f"fiber{suffix}")) or 0.0, 1),
        "sodiumMg": int(round(sodium_g * 1000)) if sodium_g is not None else 0,
        "saltGrams": round(salt_g or 0.0, 2),
    }


def _fallback_medical_guidance(
    product_name: str,
    nutrients: dict[str, Any],
    conditions: list[str],
) -> tuple[list[dict[str, str]], str, str]:
    sugar = float(nutrients.get("sugarGrams") or 0)
    sodium = float(nutrients.get("sodiumMg") or 0)
    sat_fat = float(nutrients.get("saturatedFatGrams") or 0)
    carbs = float(nutrients.get("carbsGrams") or 0)

    guidance: list[dict[str, str]] = []
    for cond in conditions:
        low = cond.lower()
        if "diabet" in low or "insulin" in low or "pcos" in low:
            if sugar >= 15 or carbs >= 45:
                verdict = "Generally avoid" if sugar >= 22 else "Eat with caution"
                reason = f"Contains ~{sugar}g sugar and ~{carbs}g carbs per 100g; monitor portion size and blood glucose impact."
            else:
                verdict = "Generally compatible"
                reason = f"Relatively modest sugar (~{sugar}g/100g); check serving size and ingredient list."
        elif "hypertension" in low or "blood pressure" in low or "high bp" in low:
            if sodium >= 600:
                verdict = "Generally avoid"
                reason = f"High sodium (~{int(sodium)}mg per 100g) can elevate blood pressure."
            elif sodium >= 250:
                verdict = "Eat with caution"
                reason = f"Moderate sodium (~{int(sodium)}mg per 100g); keep portions measured."
            else:
                verdict = "Generally compatible"
                reason = f"Low sodium (~{int(sodium)}mg per 100g) per packaged label."
        elif "cholesterol" in low or "heart" in low:
            if sat_fat >= 5:
                verdict = "Eat with caution"
                reason = f"Contains ~{sat_fat}g saturated fat per 100g; limit frequent intake."
            else:
                verdict = "Generally compatible"
                reason = f"Low saturated fat (~{sat_fat}g per 100g) based on packaged nutrition facts."
        elif "kidney" in low or "ckd" in low:
            if sodium >= 400:
                verdict = "Eat with caution"
                reason = f"Contains ~{int(sodium)}mg sodium per 100g and check additives for phosphorus/potassium."
            else:
                verdict = "Eat with caution"
                reason = "Review packaged ingredients for phosphate additives and potassium levels with your dietitian."
        else:
            verdict = "Eat with caution"
            reason = f"Review the packaged ingredients and nutrition facts for {product_name} against your individual plan."
        guidance.append({"condition": cond[:60], "verdict": verdict, "reason": reason[:180]})

    storage = "Store in a cool, dry place (or refrigerate after opening as directed on the package) and check the printed best-before date."
    summary = "Packaged nutrition facts and ingredient disclosures retrieved from Open Food Facts."
    return guidance, storage, summary


def _enrich_with_groq(
    *,
    product_name: str,
    brand: str,
    category: str,
    nutrients: dict[str, Any],
    ingredients_text: str,
    allergens: list[str],
    nutri_score: str | None,
    nova_group: int | None,
    conditions: list[str],
) -> tuple[list[dict[str, str]], str, str]:
    if not is_ai_key_configured():
        return _fallback_medical_guidance(product_name, nutrients, conditions)

    schema = {
        "type": "OBJECT",
        "properties": {
            "healthSummary": {"type": "STRING"},
            "storageRecommendation": {"type": "STRING"},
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
        "required": ["healthSummary", "storageRecommendation", "medicalGuidance"],
    }

    prompt = (
        f'Evaluate this real packaged food product based strictly on its label facts.\n'
        f'Product: {product_name} ({brand or "Generic brand"}, category: {category})\n'
        f'Per 100g: {nutrients["calories"]} kcal, Protein {nutrients["proteinGrams"]}g, '
        f'Carbs {nutrients["carbsGrams"]}g (Sugar {nutrients["sugarGrams"]}g), '
        f'Fat {nutrients["fatGrams"]}g (Saturated {nutrients["saturatedFatGrams"]}g), '
        f'Fiber {nutrients["fiberGrams"]}g, Sodium {nutrients["sodiumMg"]}mg\n'
        f'Nutri-Score: {nutri_score or "Not rated"}, NOVA group: {nova_group or "Not rated"}\n'
        f'Allergens: {", ".join(allergens) if allergens else "None listed"}\n'
        f'Ingredients: {(ingredients_text or "Not listed")[:600]}\n'
        f'Medical conditions to evaluate: {", ".join(conditions)}\n\n'
        'Rules:\n'
        '1. Write a concise 1-2 sentence factual healthSummary highlighting key nutritional strengths/watch-outs (sugar, sodium, processing, fiber, protein).\n'
        '2. Provide a practical 1-sentence storageRecommendation.\n'
        '3. For EACH listed medical condition, set verdict EXACTLY to "Generally compatible", "Eat with caution", or "Generally avoid" with a factual 1-sentence reason grounded in the label values above. Never diagnose.'
    )

    try:
        parsed = generate_json_with_retry(
            parts=[{"text": prompt}],
            response_schema=schema,
            model=NUTRISCAN_AI_MODEL,
            thinking_level="LOW",
            max_completion_tokens=700,
        )
        if not isinstance(parsed, dict):
            return _fallback_medical_guidance(product_name, nutrients, conditions)

        raw_guidance = parsed.get("medicalGuidance")
        guidance: list[dict[str, str]] = []
        if isinstance(raw_guidance, list):
            for item in raw_guidance[:10]:
                if isinstance(item, dict):
                    guidance.append(
                        {
                            "condition": str(item.get("condition") or "General Health")[:60],
                            "verdict": _normalize_verdict(item.get("verdict")),
                            "reason": str(
                                item.get("reason")
                                or "Check portion size and consult a clinician for individualized advice."
                            )[:180],
                        }
                    )
        if not guidance:
            return _fallback_medical_guidance(product_name, nutrients, conditions)

        storage = str(
            parsed.get("storageRecommendation")
            or "Follow the storage instructions and best-before date printed on the package."
        )[:320]
        summary = str(
            parsed.get("healthSummary")
            or "Nutrition and ingredient profile retrieved from packaged product label data."
        )[:360]
        return guidance, storage, summary
    except (GeminiServiceError, Exception):
        return _fallback_medical_guidance(product_name, nutrients, conditions)


def lookup_barcode_product(
    *,
    barcode: str,
    medical_conditions: list[str] | None = None,
) -> dict[str, Any]:
    cleaned_code = clean_barcode(barcode)
    product = _fetch_open_food_facts(cleaned_code)

    product_name = (
        str(
            product.get("product_name_en")
            or product.get("product_name")
            or product.get("generic_name")
            or ""
        ).strip()
        or f"Packaged Product ({cleaned_code})"
    )[:140]
    brand = str(product.get("brands") or "").strip()[:120]
    quantity = str(product.get("quantity") or "").strip()[:60]
    serving_size = str(product.get("serving_size") or "").strip()[:60]

    cat_tags = product.get("categories_tags") if isinstance(product.get("categories_tags"), list) else []
    cat_str = str(product.get("categories") or "")
    category, suggested_storage = _infer_category(
        [str(c) for c in cat_tags], cat_str, product_name
    )
    category = normalize_category(category)

    nutriments = product.get("nutriments") if isinstance(product.get("nutriments"), dict) else {}
    per_100g = _extract_nutrients(nutriments, "_100g")
    has_serving_data = any(
        nutriments.get(f"{k}_serving") is not None
        for k in ("energy-kcal", "proteins", "carbohydrates", "fat", "sugars")
    )
    per_serving = _extract_nutrients(nutriments, "_serving") if has_serving_data else None

    raw_ns = str(product.get("nutriscore_grade") or "").strip().upper()
    nutri_score = raw_ns if raw_ns in ("A", "B", "C", "D", "E") else None

    raw_eco = str(product.get("ecoscore_grade") or "").strip().upper()
    eco_score = raw_eco if raw_eco in ("A", "B", "C", "D", "E") else None

    raw_nova = product.get("nova_group")
    try:
        nova_int = int(raw_nova)
        nova_group = nova_int if nova_int in (1, 2, 3, 4) else None
    except (TypeError, ValueError):
        nova_group = None

    raw_levels = product.get("nutrient_levels") if isinstance(product.get("nutrient_levels"), dict) else {}
    nutrient_levels = {
        "fat": str(raw_levels.get("fat") or "").lower() or None,
        "saturatedFat": str(raw_levels.get("saturated-fat") or "").lower() or None,
        "sugars": str(raw_levels.get("sugars") or "").lower() or None,
        "salt": str(raw_levels.get("salt") or "").lower() or None,
    }

    ingredients_text = str(
        product.get("ingredients_text_en") or product.get("ingredients_text") or ""
    ).strip()[:1600]
    allergens = _clean_tag_list(product.get("allergens_tags"), str(product.get("allergens") or ""), limit=16)
    traces = _clean_tag_list(product.get("traces_tags"), str(product.get("traces") or ""), limit=12)
    additives = [
        _clean_tag(str(a)).upper()
        for a in (product.get("additives_tags") or [])
        if str(a).strip()
    ][:18]
    labels = _clean_tag_list(product.get("labels_tags"), "", limit=12)

    image_url = (
        _safe_https_url(product.get("image_front_url"))
        or _safe_https_url(product.get("image_url"))
        or _safe_https_url(product.get("image_front_small_url"))
    )

    conditions = (
        [str(c).strip()[:60] for c in medical_conditions if str(c).strip()][:8]
        if medical_conditions
        else DEFAULT_MEDICAL_CONDITIONS
    )

    medical_guidance, storage_rec, health_summary = _enrich_with_groq(
        product_name=product_name,
        brand=brand,
        category=category,
        nutrients=per_100g,
        ingredients_text=ingredients_text,
        allergens=allergens,
        nutri_score=nutri_score,
        nova_group=nova_group,
        conditions=conditions,
    )

    key_nutrients = [
        f"Calories: {per_100g['calories']} kcal (per 100g)",
        f"Protein: {per_100g['proteinGrams']}g",
        f"Carbs: {per_100g['carbsGrams']}g",
        f"Sugar: {per_100g['sugarGrams']}g",
        f"Fat: {per_100g['fatGrams']}g (Sat: {per_100g['saturatedFatGrams']}g)",
        f"Fiber: {per_100g['fiberGrams']}g",
        f"Sodium: {per_100g['sodiumMg']}mg",
    ]
    if nutri_score:
        key_nutrients.append(f"Nutri-Score: {nutri_score}")
    if nova_group:
        key_nutrients.append(f"NOVA Group {nova_group}")
    if allergens:
        key_nutrients.append(f"Allergens: {', '.join(allergens[:5])}")

    return {
        "barcode": cleaned_code,
        "productName": product_name,
        "brand": brand,
        "quantity": quantity,
        "servingSize": serving_size,
        "category": category,
        "suggestedStorageLocation": suggested_storage,
        "imageUrl": image_url,
        "nutriScore": nutri_score,
        "novaGroup": nova_group,
        "novaLabel": NOVA_LABELS.get(nova_group) if nova_group else None,
        "ecoScore": eco_score,
        "nutrientsPer100g": per_100g,
        "nutrientsPerServing": per_serving,
        "nutrientLevels": nutrient_levels,
        "ingredientsText": ingredients_text,
        "allergens": allergens,
        "traces": traces,
        "additives": additives,
        "labels": labels,
        "packaging": str(product.get("packaging") or "").strip()[:240],
        "countries": str(product.get("countries") or "").strip()[:180],
        "stores": str(product.get("stores") or "").strip()[:180],
        "healthSummary": health_summary,
        "storageRecommendation": storage_rec,
        "caloriesNote": f"{per_100g['calories']} kcal per 100g"
        + (f" ({per_serving['calories']} kcal per {serving_size})" if per_serving and serving_size else ""),
        "keyNutrients": key_nutrients[:14],
        "medicalGuidance": medical_guidance,
        "source": "Open Food Facts",
    }
