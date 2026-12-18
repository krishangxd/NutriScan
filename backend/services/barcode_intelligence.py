"""
Packaged Food Barcode Lookup & Nutrition Intelligence — strictly in Python.

Supports:
1. Direct GTIN/EAN/UPC barcode lookup against Open Food Facts v2 (including
   12-digit UPC-A <-> 13-digit EAN-13 zero-prefix normalization) with
   UPCitemdb fallback for regional products not yet in Open Food Facts.
2. Vision-assisted barcode & packaged label extraction when a camera snapshot
   or uploaded photo has glare, curved packaging, or blur that prevents local
   1D bar-line decoding.
3. Fast Groq medical-condition suitability & storage enrichment (with
   deterministic label-based fallback if the AI key is unavailable).
"""

from __future__ import annotations

import json
import re
import ssl
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from backend.gemini_client import (
    NUTRISCAN_AI_MODEL,
    NUTRISCAN_VISION_MODEL,
    GeminiServiceError,
    generate_json_with_retry,
    is_ai_key_configured,
)
from backend.services.food_intelligence import (
    DEFAULT_MEDICAL_CONDITIONS,
    _normalize_verdict,
    enforce_medical_verdict_accuracy,
    evaluate_threshold_alerts,
    normalize_category,
    reconcile_macro_calories,
)
from backend.services.fssai_standards import (
    age_bracket_short_label,
    evaluate_health_and_fssai,
    parse_optional_user_age,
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
_USER_AGENT = "NutriScan/1.0 (https://nutriscan.brainsmiths.in; krishangxd@gmail.com)"


class BarcodeNotFoundError(Exception):
    pass


def clean_barcode(raw: Any) -> str:
    digits = re.sub(r"[\s\-().]+", "", str(raw or "").strip())
    if not BARCODE_RE.match(digits):
        raise ValueError("Please provide a valid 6 to 14 digit product barcode (EAN/UPC).")
    return digits


def _barcode_variants(barcode: str) -> list[str]:
    variants = [barcode]
    if len(barcode) == 12:
        variants.append(f"0{barcode}")
    elif len(barcode) == 13 and barcode.startswith("0"):
        variants.append(barcode[1:])
    elif len(barcode) == 14 and barcode.startswith("0"):
        variants.append(barcode[1:])
    return variants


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
    if _has_word(
        joined,
        (
            "spread",
            "jam",
            "chocolate",
            "snack",
            "chip",
            "cereal",
            "pasta",
            "rice",
            "sauce",
            "oil",
            "candy",
            "cracker",
            "spice",
            "flour",
            "sugar",
            "nut",
            "confectionery",
            "noodle",
        ),
    ):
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
    if _has_word(joined, ("meal", "pizza", "sandwich", "soup", "ready meal", "frozen meal")):
        return "prepared", "Fridge"
    return "pantry", "Pantry"


def _safe_https_url(raw: Any) -> str | None:
    s = str(raw or "").strip()
    if s.startswith("https://") and len(s) < 500:
        return s
    return None


def _http_get_json(url: str, timeout: float = 10.0) -> tuple[int, dict[str, Any] | None]:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": _USER_AGENT,
            "Accept": "application/json",
        },
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=_SSL_CONTEXT) as resp:
            raw_bytes = resp.read()
            parsed = json.loads(raw_bytes.decode("utf-8", errors="replace"))
            return resp.status, parsed if isinstance(parsed, dict) else None
    except urllib.error.HTTPError as exc:
        return exc.code, None
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError):
        return 0, None


def _fetch_open_food_facts(barcode: str) -> tuple[dict[str, Any] | None, bool]:
    """
    Returns (product_dict_or_none, network_reachable).
    Tries exact barcode plus 12<->13-digit leading-zero variants.
    """
    reachable = False
    for variant in _barcode_variants(barcode):
        url = (
            f"https://world.openfoodfacts.org/api/v2/product/{variant}.json"
            f"?fields={OPEN_FOOD_FACTS_FIELDS}"
        )
        status, data = _http_get_json(url, timeout=10.0)
        if status > 0:
            reachable = True
        if status == 200 and isinstance(data, dict) and data.get("status") == 1:
            product = data.get("product")
            if isinstance(product, dict):
                return product, True
    return None, reachable


def _search_open_food_facts_by_name(query: str) -> dict[str, Any] | None:
    cleaned = re.sub(r"\s+", " ", query).strip()[:100]
    if len(cleaned) < 3:
        return None
    params = urllib.parse.urlencode(
        {
            "search_terms": cleaned,
            "search_simple": "1",
            "action": "process",
            "json": "1",
            "page_size": "3",
            "fields": OPEN_FOOD_FACTS_FIELDS,
        }
    )
    url = f"https://world.openfoodfacts.org/cgi/search.pl?{params}"
    status, data = _http_get_json(url, timeout=9.0)
    if status != 200 or not isinstance(data, dict):
        return None
    products = data.get("products")
    if not isinstance(products, list):
        return None
    for prod in products:
        if isinstance(prod, dict) and (prod.get("product_name_en") or prod.get("product_name")):
            return prod
    return None


def _fetch_upcitemdb(barcode: str) -> dict[str, Any] | None:
    """
    Public fallback lookup for packaged products not yet indexed in Open Food Facts.
    Fixed HTTPS host only (SSRF-safe).
    """
    for variant in _barcode_variants(barcode):
        url = f"https://api.upcitemdb.com/prod/trial/lookup?upc={urllib.parse.quote(variant, safe='')}"
        status, data = _http_get_json(url, timeout=7.0)
        if status == 200 and isinstance(data, dict):
            items = data.get("items")
            if isinstance(items, list) and items and isinstance(items[0], dict):
                return items[0]
    return None


def _parse_serving_grams(serving_size: str) -> float | None:
    if not serving_size:
        return None
    # Prefer parenthetical gram/ml measurement like "2 tbsp (30 g)"
    paren_match = re.search(r"\((\d+(?:[.,]\d+)?)\s*(g|gr|gram|grams|ml)\b", serving_size, re.IGNORECASE)
    if paren_match:
        try:
            val = float(paren_match.group(1).replace(",", "."))
            return val if 1 <= val <= 2000 else None
        except ValueError:
            return None
    direct_match = re.search(r"\b(\d+(?:[.,]\d+)?)\s*(g|gr|gram|grams|ml)\b", serving_size, re.IGNORECASE)
    if direct_match:
        try:
            val = float(direct_match.group(1).replace(",", "."))
            return val if 1 <= val <= 2000 else None
        except ValueError:
            return None
    return None


def _scale_nutrients_per_serving(per_100g: dict[str, Any], serving_grams: float) -> dict[str, Any]:
    factor = serving_grams / 100.0
    return {
        "calories": int(round(float(per_100g.get("calories") or 0) * factor)),
        "proteinGrams": round(float(per_100g.get("proteinGrams") or 0) * factor, 1),
        "carbsGrams": round(float(per_100g.get("carbsGrams") or 0) * factor, 1),
        "sugarGrams": round(float(per_100g.get("sugarGrams") or 0) * factor, 1),
        "fatGrams": round(float(per_100g.get("fatGrams") or 0) * factor, 1),
        "saturatedFatGrams": round(float(per_100g.get("saturatedFatGrams") or 0) * factor, 1),
        "fiberGrams": round(float(per_100g.get("fiberGrams") or 0) * factor, 1),
        "sodiumMg": int(round(float(per_100g.get("sodiumMg") or 0) * factor)),
        "saltGrams": round(float(per_100g.get("saltGrams") or 0) * factor, 2),
    }


def _extract_nutrients(nutriments: dict[str, Any], suffix: str) -> dict[str, Any]:
    kcal = _safe_float(nutriments.get(f"energy-kcal{suffix}"))
    if kcal is None:
        kj = _safe_float(nutriments.get(f"energy-kj{suffix}") or nutriments.get(f"energy{suffix}"))
        if kj is not None:
            kcal = round(kj / 4.184, 1) if kj > 30 else round(kj, 1)

    sodium_g = _safe_float(nutriments.get(f"sodium{suffix}"))
    salt_g = _safe_float(nutriments.get(f"salt{suffix}"))
    if sodium_g is None and salt_g is not None:
        sodium_g = round(salt_g / 2.5, 4)
    if salt_g is None and sodium_g is not None:
        salt_g = round(sodium_g * 2.5, 2)

    extracted = {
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
    return reconcile_macro_calories(extracted)


def _fallback_medical_guidance(
    product_name: str,
    nutrients: dict[str, Any],
    conditions: list[str],
    user_age: int | None = None,
) -> tuple[list[dict[str, str]], str, str]:
    sugar = float(nutrients.get("sugarGrams") or 0)
    sodium = float(nutrients.get("sodiumMg") or 0)
    sat_fat = float(nutrients.get("saturatedFatGrams") or 0)
    carbs = float(nutrients.get("carbsGrams") or 0)

    guidance: list[dict[str, str]] = []
    for cond in conditions[:8]:
        low = cond.lower()
        if "diabet" in low or "pcos" in low:
            if sugar >= 15 or carbs >= 45:
                verdict = "Generally avoid" if sugar >= 25 else "Eat with caution"
                reason = f"Contains ~{sugar}g sugar and ~{carbs}g carbs per 100g; monitor portion size and blood glucose impact."
            else:
                verdict = "Generally compatible"
                reason = f"Relatively modest sugar (~{sugar}g/100g); check serving size and ingredient list."
        elif "hypertension" in low or "blood pressure" in low:
            if sodium >= 600:
                verdict = "Generally avoid"
                reason = f"High sodium (~{int(sodium)}mg per 100g) can elevate blood pressure."
            elif sodium >= 300:
                verdict = "Eat with caution"
                reason = f"Moderate sodium (~{int(sodium)}mg per 100g); keep portions measured."
            else:
                verdict = "Generally compatible"
                reason = f"Low sodium (~{int(sodium)}mg per 100g) per packaged label."
        elif "cholesterol" in low or "heart" in low or "fatty liver" in low:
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
    age_note = (
        f" Evaluated for age {user_age} ({age_bracket_short_label(user_age)})."
        if user_age is not None
        else ""
    )
    summary = f"Packaged nutrition facts and ingredient disclosures retrieved from packaged product records.{age_note}"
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
    user_age: int | None = None,
) -> tuple[list[dict[str, str]], str, str]:
    if not is_ai_key_configured():
        return _fallback_medical_guidance(product_name, nutrients, conditions, user_age=user_age)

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

    age_context = (
        f"User age: {user_age} years ({age_bracket_short_label(user_age)})\n"
        if user_age is not None
        else ""
    )
    prompt = (
        f"Evaluate this real packaged food product based strictly on its label facts.\n"
        f"Product: {product_name} ({brand or 'Generic brand'}, category: {category})\n"
        f"Per 100g: {nutrients['calories']} kcal, Protein {nutrients['proteinGrams']}g, "
        f"Carbs {nutrients['carbsGrams']}g (Sugar {nutrients['sugarGrams']}g), "
        f"Fat {nutrients['fatGrams']}g (Saturated {nutrients['saturatedFatGrams']}g), "
        f"Fiber {nutrients['fiberGrams']}g, Sodium {nutrients['sodiumMg']}mg\n"
        f"Nutri-Score: {nutri_score or 'Not rated'}, NOVA group: {nova_group or 'Not rated'}\n"
        f"Allergens: {', '.join(allergens) if allergens else 'None listed'}\n"
        f"Ingredients: {(ingredients_text or 'Not listed')[:600]}\n"
        f"{age_context}"
        f"Medical conditions to evaluate: {', '.join(conditions)}\n\n"
        "Rules:\n"
        "1. Write a concise 1-2 sentence factual healthSummary highlighting key nutritional strengths/watch-outs (sugar, sodium, processing, fiber, protein, and life-stage age considerations if provided).\n"
        "2. Provide a practical 1-sentence storageRecommendation.\n"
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
            return _fallback_medical_guidance(product_name, nutrients, conditions, user_age=user_age)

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
            return _fallback_medical_guidance(product_name, nutrients, conditions, user_age=user_age)

        storage = str(
            parsed.get("storageRecommendation")
            or "Follow the storage instructions and best-before date printed on the package."
        )[:320]
        summary = str(
            parsed.get("healthSummary")
            or "Nutrition and ingredient profile retrieved from packaged product label data."
        )[:360]
        return enforce_medical_verdict_accuracy(guidance, nutrients), storage, summary
    except (GeminiServiceError, Exception):
        guidance_fb, storage_fb, summary_fb = _fallback_medical_guidance(product_name, nutrients, conditions, user_age=user_age)
        return enforce_medical_verdict_accuracy(guidance_fb, nutrients), storage_fb, summary_fb


def _normalize_open_food_facts_product(
    *,
    cleaned_code: str,
    product: dict[str, Any],
    medical_conditions: list[str] | None,
    thresholds: dict[str, Any] | None = None,
    source_label: str = "Open Food Facts",
    user_age: int | None = None,
) -> dict[str, Any]:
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
    if has_serving_data:
        per_serving = _extract_nutrients(nutriments, "_serving")
    else:
        parsed_grams = _parse_serving_grams(serving_size)
        per_serving = _scale_nutrients_per_serving(per_100g, parsed_grams) if parsed_grams else None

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
        user_age=user_age,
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

    eval_basis = per_serving if per_serving else per_100g
    eval_label = f"per {serving_size}" if (per_serving and serving_size) else ("per serving" if per_serving else "per 100g")
    threshold_alerts = evaluate_threshold_alerts(eval_basis, thresholds, basis_label=eval_label)
    for alert in threshold_alerts[:2]:
        key_nutrients.append(f"Threshold: {alert['detail']}")

    fssai_bundle = evaluate_health_and_fssai(
        per_100g,
        food_name=product_name,
        category=category,
        nova_group=nova_group,
        ingredients_text=ingredients_text,
        user_age=user_age,
    )

    return {
        "barcode": str(product.get("code") or cleaned_code),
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
        "keyNutrients": key_nutrients,
        "medicalGuidance": medical_guidance,
        "thresholdAlerts": threshold_alerts,
        "healthEvaluation": fssai_bundle["healthEvaluation"],
        "fssaiComparison": fssai_bundle["fssaiComparison"],
        "fssaiIngredients": fssai_bundle["fssaiIngredients"],
        "source": source_label,
    }


def _normalize_upcitemdb_product(
    *,
    cleaned_code: str,
    item: dict[str, Any],
    medical_conditions: list[str] | None,
    thresholds: dict[str, Any] | None = None,
    user_age: int | None = None,
) -> dict[str, Any]:
    title = str(item.get("title") or "").strip()[:140] or f"Packaged Product ({cleaned_code})"
    brand = str(item.get("brand") or "").strip()[:120]
    size = str(item.get("size") or item.get("weight") or "").strip()[:60]
    desc = str(item.get("description") or "").strip()[:1200]
    cat_str = str(item.get("category") or "")

    # Try enriching with Open Food Facts search by product name + brand
    off_match = _search_open_food_facts_by_name(f"{brand} {title}".strip())
    if off_match is not None:
        normalized = _normalize_open_food_facts_product(
            cleaned_code=cleaned_code,
            product=off_match,
            medical_conditions=medical_conditions,
            thresholds=thresholds,
            source_label="UPCitemdb + Open Food Facts",
            user_age=user_age,
        )
        normalized["barcode"] = cleaned_code
        return normalized

    category, suggested_storage = _infer_category([], cat_str, title)
    category = normalize_category(category)
    images = item.get("images") if isinstance(item.get("images"), list) else []
    image_url = next((_safe_https_url(img) for img in images if _safe_https_url(img)), None)
    empty_nutrients = {
        "calories": 0,
        "proteinGrams": 0.0,
        "carbsGrams": 0.0,
        "sugarGrams": 0.0,
        "fatGrams": 0.0,
        "saturatedFatGrams": 0.0,
        "fiberGrams": 0.0,
        "sodiumMg": 0,
        "saltGrams": 0.0,
    }
    conditions = (
        [str(c).strip()[:60] for c in medical_conditions if str(c).strip()][:8]
        if medical_conditions
        else DEFAULT_MEDICAL_CONDITIONS
    )
    medical_guidance, storage_rec, health_summary = _enrich_with_groq(
        product_name=title,
        brand=brand,
        category=category,
        nutrients=empty_nutrients,
        ingredients_text=desc,
        allergens=[],
        nutri_score=None,
        nova_group=None,
        conditions=conditions,
        user_age=user_age,
    )
    return {
        "barcode": cleaned_code,
        "productName": title,
        "brand": brand,
        "quantity": size,
        "servingSize": "",
        "category": category,
        "suggestedStorageLocation": suggested_storage,
        "imageUrl": image_url,
        "nutriScore": None,
        "novaGroup": None,
        "novaLabel": None,
        "ecoScore": None,
        "nutrientsPer100g": empty_nutrients,
        "nutrientsPerServing": None,
        "nutrientLevels": {"fat": None, "saturatedFat": None, "sugars": None, "salt": None},
        "ingredientsText": desc or "Detailed nutrition facts were not listed for this barcode; verify the printed package label.",
        "allergens": [],
        "traces": [],
        "additives": [],
        "labels": [],
        "packaging": "",
        "countries": "",
        "stores": "",
        "healthSummary": health_summary,
        "storageRecommendation": storage_rec,
        "caloriesNote": "Check printed nutrition label on package",
        "keyNutrients": ["Product identified via barcode catalog (nutrition table not yet uploaded to Open Food Facts)"],
        "medicalGuidance": medical_guidance,
        "thresholdAlerts": [],
        "healthEvaluation": None,
        "fssaiComparison": None,
        "fssaiIngredients": [],
        "source": "UPCitemdb",
    }


def lookup_barcode_product(
    *,
    barcode: str,
    medical_conditions: list[str] | None = None,
    thresholds: dict[str, Any] | None = None,
    user_age: int | None = None,
) -> dict[str, Any]:
    parsed_age = parse_optional_user_age(user_age)
    cleaned_code = clean_barcode(barcode)
    off_product, off_reachable = _fetch_open_food_facts(cleaned_code)
    if off_product is not None:
        return _normalize_open_food_facts_product(
            cleaned_code=cleaned_code,
            product=off_product,
            medical_conditions=medical_conditions,
            thresholds=thresholds,
            source_label="Open Food Facts",
            user_age=parsed_age,
        )

    upc_item = _fetch_upcitemdb(cleaned_code)
    if upc_item is not None:
        return _normalize_upcitemdb_product(
            cleaned_code=cleaned_code,
            item=upc_item,
            medical_conditions=medical_conditions,
            thresholds=thresholds,
            user_age=parsed_age,
        )

    if not off_reachable:
        raise RuntimeError(
            "Could not reach the packaged food barcode database right now. Please try again in a moment."
        )

    raise BarcodeNotFoundError(
        f"No packaged product was found for barcode {cleaned_code}. Double-check the digits or use Food Photo Scan."
    )


def lookup_barcode_from_image(
    *,
    image_base64: str,
    mime_type: str,
    medical_conditions: list[str] | None = None,
    thresholds: dict[str, Any] | None = None,
    user_age: int | None = None,
) -> dict[str, Any]:
    """
    Vision-assisted barcode reader for photos / camera snapshots where glare,
    curved wrappers, or blur prevent client-side 1D bar decoding.
    Reads printed barcode digits (and visible product name/brand) via Groq Vision,
    then fetches real product data from Open Food Facts / UPCitemdb.
    """
    if not is_ai_key_configured():
        raise BarcodeNotFoundError(
            "Could not decode the barcode bars from that photo. Hold the barcode closer and flatter, or type the barcode digits below."
        )

    schema = {
        "type": "OBJECT",
        "properties": {
            "barcodeDigits": {"type": "STRING"},
            "productName": {"type": "STRING"},
            "brand": {"type": "STRING"},
        },
        "required": ["barcodeDigits", "productName", "brand"],
    }

    prompt = (
        "Inspect this packaged food or barcode image carefully.\n"
        "1. If a barcode (EAN-13, EAN-8, UPC-A, UPC-E, GTIN) and its printed digits are visible, "
        "return ONLY the exact numeric digits in barcodeDigits (no spaces or dashes, empty string if not legible).\n"
        "2. If a packaged product name or brand is visible on the packaging, return productName and brand "
        "(empty strings if not visible).\n"
        "Never invent or guess digits you cannot clearly read."
    )

    parsed = generate_json_with_retry(
        parts=[
            {"text": prompt},
            {"inlineData": {"mimeType": mime_type, "data": image_base64}},
        ],
        response_schema=schema,
        model=NUTRISCAN_VISION_MODEL,
        thinking_level="LOW",
        max_completion_tokens=220,
    )

    if not isinstance(parsed, dict):
        raise BarcodeNotFoundError(
            "Could not read a barcode or product label from that image. Please take a closer, clearer photo or enter the barcode numbers manually."
        )

    raw_digits = re.sub(r"[^\d]+", "", str(parsed.get("barcodeDigits") or ""))
    product_name = str(parsed.get("productName") or "").strip()[:120]
    brand = str(parsed.get("brand") or "").strip()[:80]

    parsed_age = parse_optional_user_age(user_age)

    # 1. Try exact extracted barcode digits first
    if BARCODE_RE.match(raw_digits):
        try:
            return lookup_barcode_product(
                barcode=raw_digits,
                medical_conditions=medical_conditions,
                thresholds=thresholds,
                user_age=parsed_age,
            )
        except BarcodeNotFoundError:
            # Fall through to Open Food Facts name search if the regional barcode wasn't indexed
            pass

    # 2. Fallback: search Open Food Facts by visible brand + product name
    query = f"{brand} {product_name}".strip()
    if len(query) >= 3:
        off_match = _search_open_food_facts_by_name(query)
        if off_match is not None:
            matched_code = raw_digits if BARCODE_RE.match(raw_digits) else str(off_match.get("code") or "00000000")
            return _normalize_open_food_facts_product(
                cleaned_code=matched_code,
                product=off_match,
                medical_conditions=medical_conditions,
                thresholds=thresholds,
                source_label="Open Food Facts (Vision Match)",
                user_age=parsed_age,
            )

    if BARCODE_RE.match(raw_digits):
        raise BarcodeNotFoundError(
            f"Read barcode {raw_digits}, but it is not yet listed in Open Food Facts. You can scan the product with Food Photo Scan instead."
        )

    raise BarcodeNotFoundError(
        "Could not clearly read a barcode number from that photo. Hold the barcode closer with good lighting, or type the digits directly below."
    )
