"""
Deterministic FSSAI / ICMR-NIN Per-100g Standard Comparison, Health Verdict Engine,
and FSSAI Descending-Weight (QUID) Ingredient Estimator.
"""

from __future__ import annotations

import re
from typing import Any

MIN_USER_AGE = 10
MAX_USER_AGE = 120


def parse_optional_user_age(raw: Any) -> int | None:
    """
    Validates optional user age in whole years (minimum 10 per NutriScan Privacy Policy, max 120).
    Returns None when omitted/empty; raises ValueError when invalid.
    """
    if raw is None or raw == "":
        return None
    if isinstance(raw, bool):
        raise ValueError("Age must be a whole number of years.")
    if isinstance(raw, int):
        age = raw
    elif isinstance(raw, float):
        if raw != raw or not raw.is_integer():
            raise ValueError("Age must be a whole number of years.")
        age = int(raw)
    elif isinstance(raw, str):
        stripped = raw.strip()
        if not stripped:
            return None
        if not re.fullmatch(r"-?\d+", stripped):
            raise ValueError("Age must be a whole number of years.")
        age = int(stripped)
    else:
        raise ValueError("Age must be a whole number of years.")

    if age < MIN_USER_AGE:
        raise ValueError(
            f"Users must be at least {MIN_USER_AGE} years old per our Privacy Policy."
        )
    if age > MAX_USER_AGE:
        raise ValueError(
            f"Please enter a valid age between {MIN_USER_AGE} and {MAX_USER_AGE}."
        )
    return age


def age_bracket_short_label(age: int) -> str:
    if age < 18:
        return "Youth 10–17"
    if age >= 65:
        return "Senior 65+"
    return "Adult 18–64"

# Solid-food benchmarks per 100g aligned with FSSAI HFSS, Labelling & Display, and ICMR-NIN guidelines
_SOLID_STANDARDS: list[dict[str, Any]] = [
    {
        "nutrient": "calories",
        "label": "Energy (Calories)",
        "unit": "kcal",
        "min": 100.0,
        "max": 275.0,
        "kind": "upper_limit",
        "standardLabel": "100–275 kcal / 100g",
    },
    {
        "nutrient": "proteinGrams",
        "label": "Protein",
        "unit": "g",
        "min": 5.0,
        "max": 15.0,
        "kind": "beneficial",
        "standardLabel": "≥ 5.0 g / 100g (Rich ≥ 15 g)",
    },
    {
        "nutrient": "carbsGrams",
        "label": "Carbohydrates",
        "unit": "g",
        "min": 15.0,
        "max": 60.0,
        "kind": "balanced",
        "standardLabel": "15–60 g / 100g",
    },
    {
        "nutrient": "sugarGrams",
        "label": "Total Sugars",
        "unit": "g",
        "min": 5.0,
        "max": 10.0,
        "kind": "upper_limit",
        "standardLabel": "≤ 10.0 g / 100g (Low ≤ 5 g)",
    },
    {
        "nutrient": "fatGrams",
        "label": "Total Fat",
        "unit": "g",
        "min": 3.0,
        "max": 17.5,
        "kind": "upper_limit",
        "standardLabel": "≤ 17.5 g / 100g (Low ≤ 3 g)",
    },
    {
        "nutrient": "saturatedFatGrams",
        "label": "Saturated Fat",
        "unit": "g",
        "min": 1.5,
        "max": 5.0,
        "kind": "upper_limit",
        "standardLabel": "≤ 5.0 g / 100g (Low ≤ 1.5 g)",
    },
    {
        "nutrient": "fiberGrams",
        "label": "Dietary Fiber",
        "unit": "g",
        "min": 3.0,
        "max": 6.0,
        "kind": "beneficial",
        "standardLabel": "≥ 3.0 g / 100g (High ≥ 6 g)",
    },
    {
        "nutrient": "sodiumMg",
        "label": "Sodium",
        "unit": "mg",
        "min": 120.0,
        "max": 600.0,
        "kind": "upper_limit",
        "standardLabel": "≤ 600 mg / 100g (Low ≤ 120 mg)",
    },
]

# Liquid/beverage benchmarks per 100ml aligned with FSSAI liquid profiling cutoffs
_BEVERAGE_STANDARDS: list[dict[str, Any]] = [
    {
        "nutrient": "calories",
        "label": "Energy (Calories)",
        "unit": "kcal",
        "min": 20.0,
        "max": 70.0,
        "kind": "upper_limit",
        "standardLabel": "≤ 70 kcal / 100ml (Low ≤ 20)",
    },
    {
        "nutrient": "proteinGrams",
        "label": "Protein",
        "unit": "g",
        "min": 1.5,
        "max": 5.0,
        "kind": "beneficial",
        "standardLabel": "≥ 1.5 g / 100ml (Rich ≥ 5 g)",
    },
    {
        "nutrient": "carbsGrams",
        "label": "Carbohydrates",
        "unit": "g",
        "min": 2.5,
        "max": 10.0,
        "kind": "balanced",
        "standardLabel": "2.5–10 g / 100ml",
    },
    {
        "nutrient": "sugarGrams",
        "label": "Total Sugars",
        "unit": "g",
        "min": 2.5,
        "max": 5.0,
        "kind": "upper_limit",
        "standardLabel": "≤ 5.0 g / 100ml (Low ≤ 2.5 g)",
    },
    {
        "nutrient": "fatGrams",
        "label": "Total Fat",
        "unit": "g",
        "min": 1.5,
        "max": 8.75,
        "kind": "upper_limit",
        "standardLabel": "≤ 8.75 g / 100ml (Low ≤ 1.5 g)",
    },
    {
        "nutrient": "saturatedFatGrams",
        "label": "Saturated Fat",
        "unit": "g",
        "min": 0.75,
        "max": 2.5,
        "kind": "upper_limit",
        "standardLabel": "≤ 2.5 g / 100ml (Low ≤ 0.75 g)",
    },
    {
        "nutrient": "fiberGrams",
        "label": "Dietary Fiber",
        "unit": "g",
        "min": 1.5,
        "max": 3.0,
        "kind": "beneficial",
        "standardLabel": "≥ 1.5 g / 100ml (High ≥ 3 g)",
    },
    {
        "nutrient": "sodiumMg",
        "label": "Sodium",
        "unit": "mg",
        "min": 60.0,
        "max": 300.0,
        "kind": "upper_limit",
        "standardLabel": "≤ 300 mg / 100ml (Low ≤ 60 mg)",
    },
]


def _clean_num(val: Any) -> float:
    try:
        n = float(val)
        return n if n >= 0 and n == n else 0.0
    except (TypeError, ValueError):
        return 0.0


def _fmt_val(val: float, unit: str) -> str:
    if unit in ("kcal", "mg"):
        return f"{int(round(val))}{unit}"
    return f"{round(val, 1)}{unit}"


def compare_nutrients_to_fssai(
    nutrients_per_100g: dict[str, Any],
    *,
    category: str = "other",
) -> dict[str, Any]:
    """
    Compares a food's nutrients per 100g (or 100ml for beverages) against FSSAI standards.
    Explicitly flags every nutrient that is 'more', 'less', or 'within' the standard range.
    """
    is_beverage = str(category or "").strip().lower() == "beverage"
    basis_label = "per 100ml" if is_beverage else "per 100g"
    specs = _BEVERAGE_STANDARDS if is_beverage else _SOLID_STANDARDS

    items: list[dict[str, Any]] = []
    more_count = 0
    less_count = 0
    concern_excess_count = 0
    concern_deficient_count = 0

    for spec in specs:
        key = spec["nutrient"]
        label = spec["label"]
        unit = spec["unit"]
        std_min = float(spec["min"])
        std_max = float(spec["max"])
        kind = spec["kind"]
        actual = _clean_num(nutrients_per_100g.get(key))
        actual_out = int(round(actual)) if unit in ("kcal", "mg") else round(actual, 1)

        if actual > std_max:
            status = "more"
            more_count += 1
            diff = actual - std_max
            diff_str = _fmt_val(diff, unit)
            if kind == "upper_limit":
                assessment = "high_concern"
                concern_excess_count += 1
                delta_text = f"+{diff_str} more than FSSAI { _fmt_val(std_max, unit) } limit"
            elif kind == "beneficial":
                assessment = "beneficial"
                delta_text = f"+{diff_str} more than { _fmt_val(std_max, unit) } rich benchmark"
            else:
                assessment = "caution"
                concern_excess_count += 1
                delta_text = f"+{diff_str} more than { _fmt_val(std_max, unit) } standard range"
        elif actual < std_min:
            status = "less"
            less_count += 1
            diff = std_min - actual
            diff_str = _fmt_val(diff, unit)
            if kind == "beneficial":
                assessment = "low_concern"
                concern_deficient_count += 1
                delta_text = f"-{diff_str} less than FSSAI { _fmt_val(std_min, unit) } baseline"
            elif kind == "upper_limit":
                assessment = "beneficial"
                delta_text = f"-{diff_str} less than { _fmt_val(std_min, unit) } low-level benchmark"
            else:
                assessment = "neutral"
                delta_text = f"-{diff_str} less than { _fmt_val(std_min, unit) } standard range"
        else:
            status = "within"
            assessment = "optimal"
            delta_text = f"Within FSSAI standard ({spec['standardLabel']})"

        items.append(
            {
                "nutrient": key,
                "label": label,
                "actual": actual_out,
                "unit": unit,
                "standardLabel": spec["standardLabel"],
                "standardMin": std_min,
                "standardMax": std_max,
                "status": status,  # 'more' | 'less' | 'within'
                "assessment": assessment,  # 'beneficial' | 'optimal' | 'neutral' | 'caution' | 'high_concern' | 'low_concern'
                "deltaText": delta_text,
            }
        )

    return {
        "basisLabel": basis_label,
        "items": items,
        "moreCount": more_count,
        "lessCount": less_count,
        "concernExcessCount": concern_excess_count,
        "concernDeficientCount": concern_deficient_count,
    }


def normalize_fssai_ingredients(
    raw_ingredients: Any,
    *,
    food_name: str = "",
    nutrients_per_100g: dict[str, Any] | None = None,
    detected_items: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """
    Normalizes LLM or rule-derived ingredients to follow FSSAI descending weight (QUID) order
    with realistic average % and grams per 100g summing cleanly near 100%.
    """
    cleaned: list[dict[str, Any]] = []
    seen: set[str] = set()

    if isinstance(raw_ingredients, list):
        for entry in raw_ingredients[:10]:
            if not isinstance(entry, dict):
                continue
            name = str(entry.get("name") or "").strip()[:80]
            if not name:
                continue
            low = name.lower()
            if low in seen:
                continue
            seen.add(low)
            pct = _clean_num(entry.get("avgPercent") or entry.get("percent") or entry.get("avgGramsPer100g"))
            grams = _clean_num(entry.get("avgGramsPer100g") or pct)
            if pct <= 0 and grams > 0:
                pct = grams
            if grams <= 0 and pct > 0:
                grams = pct
            role = str(entry.get("role") or entry.get("sourceNote") or "Ingredient").strip()[:80]
            cleaned.append(
                {
                    "name": name,
                    "avgPercent": round(pct, 1),
                    "avgGramsPer100g": round(grams, 1),
                    "sourceNote": role,
                }
            )

    if not cleaned and detected_items:
        total_w = sum(max(1.0, _clean_num(it.get("quantityAmount") or 100)) for it in detected_items)
        for it in detected_items[:8]:
            name = str(it.get("name") or "").strip()[:80]
            if not name or name.lower() in seen:
                continue
            seen.add(name.lower())
            w = max(1.0, _clean_num(it.get("quantityAmount") or 100))
            pct = round((w / total_w) * 100.0, 1) if total_w > 0 else round(100.0 / max(1, len(detected_items)), 1)
            cleaned.append(
                {
                    "name": name,
                    "avgPercent": pct,
                    "avgGramsPer100g": pct,
                    "sourceNote": "Detected meal component (FSSAI QUID order)",
                }
            )

    if not cleaned and food_name:
        cleaned.append(
            {
                "name": food_name.strip()[:80],
                "avgPercent": 100.0,
                "avgGramsPer100g": 100.0,
                "sourceNote": "Whole / single primary ingredient",
            }
        )

    if not cleaned:
        return []

    # Fill zero percentages evenly with remaining share, then normalize total to 100.0%
    positive_sum = sum(item["avgPercent"] for item in cleaned if item["avgPercent"] > 0)
    zero_items = [item for item in cleaned if item["avgPercent"] <= 0]
    if zero_items:
        remaining = max(5.0, 100.0 - positive_sum)
        per_zero = round(remaining / len(zero_items), 1)
        for idx, item in enumerate(zero_items):
            dec = max(1.0, round(per_zero * (1.15 - idx * 0.15), 1)) if len(zero_items) > 1 else per_zero
            item["avgPercent"] = dec
            item["avgGramsPer100g"] = dec

    # Sort descending per FSSAI QUID labelling order
    cleaned.sort(key=lambda x: x["avgPercent"], reverse=True)

    total = sum(item["avgPercent"] for item in cleaned)
    if total > 0 and (total < 94.0 or total > 106.0):
        scale = 100.0 / total
        for item in cleaned:
            scaled = round(max(0.5, item["avgPercent"] * scale), 1)
            item["avgPercent"] = scaled
            item["avgGramsPer100g"] = scaled

    # Rebalance rounding drift on the top item so total is close to 100g
    total_after = round(sum(item["avgPercent"] for item in cleaned), 1)
    if cleaned and abs(100.0 - total_after) <= 5.0 and cleaned[0]["avgPercent"] + (100.0 - total_after) > 0:
        adj = round(cleaned[0]["avgPercent"] + (100.0 - total_after), 1)
        cleaned[0]["avgPercent"] = adj
        cleaned[0]["avgGramsPer100g"] = adj

    return cleaned[:10]


def _split_top_level_ingredients(text: str) -> list[str]:
    parts: list[str] = []
    buf: list[str] = []
    depth = 0
    for ch in text:
        if ch in "([":
            depth += 1
            buf.append(ch)
        elif ch in ")]":
            depth = max(0, depth - 1)
            buf.append(ch)
        elif ch in (",", ";") and depth == 0:
            item = "".join(buf).strip()
            if item:
                parts.append(item)
            buf = []
        else:
            buf.append(ch)
    tail = "".join(buf).strip()
    if tail:
        parts.append(tail)
    return parts


def parse_packaged_ingredients_fssai(
    ingredients_text: str,
    nutrients_per_100g: dict[str, Any],
    *,
    product_name: str = "",
) -> list[dict[str, Any]]:
    """
    Parses packaged ingredients declared in FSSAI descending order.
    Preserves printed QUID percentages (e.g. 'Hazelnuts 13%') and computes
    realistic decreasing average % / g per 100g for undeclared ingredients.
    """
    raw = str(ingredients_text or "").strip()
    if not raw or "not listed" in raw.lower() or "not provided" in raw.lower():
        return normalize_fssai_ingredients([], food_name=product_name, nutrients_per_100g=nutrients_per_100g)

    # Strip leading "Ingredients:" prefix and allergen footnotes
    raw = re.sub(r"^\s*ingredients\s*[:\-]\s*", "", raw, flags=re.IGNORECASE)
    raw = re.split(r"\b(?:contains|may contain|allergen)\s*[:\-]", raw, maxsplit=1, flags=re.IGNORECASE)[0]

    tokens = _split_top_level_ingredients(raw)[:10]
    if not tokens:
        return normalize_fssai_ingredients([], food_name=product_name, nutrients_per_100g=nutrients_per_100g)

    parsed_rows: list[dict[str, Any]] = []
    known_total = 0.0
    unknown_indices: list[int] = []

    sugar_100 = _clean_num(nutrients_per_100g.get("sugarGrams"))
    fat_100 = _clean_num(nutrients_per_100g.get("fatGrams"))

    for idx, tok in enumerate(tokens):
        clean_tok = re.sub(r"\s+", " ", tok).strip(" .")
        if not clean_tok:
            continue
        pct_match = re.search(r"(\d+(?:[.,]\d+)?)\s*%", clean_tok)
        name_only = re.sub(r"\s*\([^)]*\)", "", clean_tok)
        name_only = re.sub(r"\d+(?:[.,]\d+)?\s*%", "", name_only).strip(" :-.")
        if not name_only:
            name_only = clean_tok[:60]
        name_only = name_only[:70].title() if name_only.islower() else name_only[:70]

        explicit_pct = None
        if pct_match:
            try:
                val = float(pct_match.group(1).replace(",", "."))
                if 0.1 <= val <= 100.0:
                    explicit_pct = round(val, 1)
            except ValueError:
                explicit_pct = None

        if explicit_pct is not None:
            known_total += explicit_pct
            parsed_rows.append(
                {
                    "name": name_only,
                    "avgPercent": explicit_pct,
                    "avgGramsPer100g": explicit_pct,
                    "sourceNote": f"Declared QUID label ({explicit_pct}%)",
                }
            )
        else:
            unknown_indices.append(len(parsed_rows))
            parsed_rows.append(
                {
                    "name": name_only,
                    "avgPercent": 0.0,
                    "avgGramsPer100g": 0.0,
                    "sourceNote": "FSSAI descending-order average estimate",
                }
            )

    if unknown_indices:
        remaining = max(5.0, 100.0 - known_total)
        # Hint primary ingredient from actual sugar/fat if index 0 or 1 is sugar/oil
        pre_allocated = 0.0
        still_unknown: list[int] = []
        for idx in unknown_indices:
            low = parsed_rows[idx]["name"].lower()
            hint_val = 0.0
            if idx == 0 and "sugar" in low and sugar_100 >= 15.0:
                hint_val = min(remaining * 0.72, max(12.0, sugar_100 * 0.92))
            elif idx <= 1 and any(w in low for w in ("oil", "fat", "butter", "ghee")) and fat_100 >= 10.0:
                hint_val = min(remaining * 0.55, max(8.0, fat_100 * 0.65))
            if hint_val >= 4.0 and (remaining - pre_allocated - hint_val) >= 2.0:
                rounded = round(hint_val, 1)
                parsed_rows[idx]["avgPercent"] = rounded
                parsed_rows[idx]["avgGramsPer100g"] = rounded
                parsed_rows[idx]["sourceNote"] = "Estimated via FSSAI order & label macros"
                pre_allocated += rounded
            else:
                still_unknown.append(idx)

        leftover = max(1.0, remaining - pre_allocated)
        if still_unknown:
            # Decreasing harmonic weights preserve FSSAI descending order
            weights = [1.0 / (rank + 1.0) for rank in range(len(still_unknown))]
            weight_sum = sum(weights)
            for idx, w in zip(still_unknown, weights):
                est = round(max(0.5, (w / weight_sum) * leftover), 1)
                parsed_rows[idx]["avgPercent"] = est
                parsed_rows[idx]["avgGramsPer100g"] = est

    parsed_rows.sort(key=lambda r: r["avgPercent"], reverse=True)
    return parsed_rows[:10]


def evaluate_health_and_fssai(
    nutrients_per_100g: dict[str, Any],
    *,
    food_name: str,
    category: str = "other",
    nova_group: int | None = None,
    raw_ingredients: Any = None,
    ingredients_text: str = "",
    detected_items: list[dict[str, Any]] | None = None,
    user_age: int | None = None,
) -> dict[str, Any]:
    """
    Produces the complete deterministic nutrition verdict ('Healthy' / 'Moderately Healthy' / 'Unhealthy'),
    nutrition factor drivers, FSSAI per-100g/100ml nutrient deviations ('more'/'less'/'within'),
    age-aware life-stage suitability adjustment, and average ingredient breakdown per 100g.
    """
    parsed_age = parse_optional_user_age(user_age)
    cat = str(category or "other").strip().lower()
    is_beverage = cat == "beverage"
    is_whole_produce = cat == "produce"
    comparison = compare_nutrients_to_fssai(nutrients_per_100g, category=cat)

    if ingredients_text:
        fssai_ingredients = parse_packaged_ingredients_fssai(
            ingredients_text, nutrients_per_100g, product_name=food_name
        )
    else:
        fssai_ingredients = normalize_fssai_ingredients(
            raw_ingredients,
            food_name=food_name,
            nutrients_per_100g=nutrients_per_100g,
            detected_items=detected_items,
        )

    cal = _clean_num(nutrients_per_100g.get("calories"))
    protein = _clean_num(nutrients_per_100g.get("proteinGrams"))
    carbs = _clean_num(nutrients_per_100g.get("carbsGrams"))
    sugar = _clean_num(nutrients_per_100g.get("sugarGrams"))
    fat = _clean_num(nutrients_per_100g.get("fatGrams"))
    sat_fat = _clean_num(nutrients_per_100g.get("saturatedFatGrams"))
    fiber = _clean_num(nutrients_per_100g.get("fiberGrams"))
    sodium = _clean_num(nutrients_per_100g.get("sodiumMg"))

    basis = comparison["basisLabel"]
    score = 72.0
    positive_factors: list[dict[str, str]] = []
    negative_factors: list[dict[str, str]] = []
    severe_red_flags = 0

    # 1. Sugar impact (intrinsic sugars in fresh whole produce are scored more gently than added sugars)
    sugar_limit = 5.0 if is_beverage else 10.0
    severe_sugar = 10.0 if is_beverage else 22.5
    if sugar > severe_sugar and not is_whole_produce:
        score -= 28.0
        severe_red_flags += 1
        negative_factors.append(
            {
                "polarity": "-",
                "factor": "Excess Sugar",
                "detail": f"{round(sugar, 1)}g {basis} far exceeds FSSAI's {sugar_limit:g}g standard",
            }
        )
    elif sugar > sugar_limit and not (is_whole_produce and sugar <= 16.0):
        score -= 14.0
        negative_factors.append(
            {
                "polarity": "-",
                "factor": "High Sugar",
                "detail": f"{round(sugar, 1)}g {basis} is above FSSAI's {sugar_limit:g}g standard",
            }
        )
    elif sugar <= (2.5 if is_beverage else 5.0):
        score += 8.0
        positive_factors.append(
            {
                "polarity": "+",
                "factor": "Low Sugar",
                "detail": f"{round(sugar, 1)}g {basis} meets FSSAI low-sugar criteria",
            }
        )

    # 2. Saturated fat impact
    sat_limit = 2.5 if is_beverage else 5.0
    if sat_fat > sat_limit * 1.8:
        score -= 22.0
        severe_red_flags += 1
        negative_factors.append(
            {
                "polarity": "-",
                "factor": "Very High Saturated Fat",
                "detail": f"{round(sat_fat, 1)}g {basis} exceeds FSSAI's {sat_limit:g}g limit",
            }
        )
    elif sat_fat > sat_limit:
        score -= 12.0
        negative_factors.append(
            {
                "polarity": "-",
                "factor": "High Saturated Fat",
                "detail": f"{round(sat_fat, 1)}g {basis} exceeds FSSAI's {sat_limit:g}g limit",
            }
        )
    elif sat_fat <= (0.75 if is_beverage else 1.5):
        score += 6.0
        positive_factors.append(
            {
                "polarity": "+",
                "factor": "Low Saturated Fat",
                "detail": f"Only {round(sat_fat, 1)}g {basis} saturated fat",
            }
        )

    # 3. Sodium impact
    na_limit = 300.0 if is_beverage else 600.0
    if sodium > na_limit * 1.5:
        score -= 22.0
        severe_red_flags += 1
        negative_factors.append(
            {
                "polarity": "-",
                "factor": "Excess Sodium",
                "detail": f"{int(round(sodium))}mg {basis} is far above FSSAI's {int(na_limit)}mg threshold",
            }
        )
    elif sodium > na_limit:
        score -= 12.0
        negative_factors.append(
            {
                "polarity": "-",
                "factor": "High Sodium",
                "detail": f"{int(round(sodium))}mg {basis} exceeds FSSAI's {int(na_limit)}mg limit",
            }
        )
    elif sodium <= (60.0 if is_beverage else 120.0):
        score += 6.0
        positive_factors.append(
            {
                "polarity": "+",
                "factor": "Low Sodium",
                "detail": f"{int(round(sodium))}mg {basis} satisfies FSSAI low-sodium cutoff",
            }
        )

    # 4. Total Fat & Calorie Density
    fat_limit = 8.75 if is_beverage else 17.5
    if fat > fat_limit:
        score -= 10.0
        negative_factors.append(
            {
                "polarity": "-",
                "factor": "High Total Fat",
                "detail": f"{round(fat, 1)}g {basis} exceeds FSSAI's {fat_limit:g}g benchmark",
            }
        )

    cal_limit = 70.0 if is_beverage else 275.0
    if cal > cal_limit * 1.35:
        score -= 10.0
        negative_factors.append(
            {
                "polarity": "-",
                "factor": "High Calorie Density",
                "detail": f"{int(round(cal))} kcal {basis} exceeds {int(cal_limit)} kcal standard",
            }
        )

    # 5. Protein & Fiber Benefits / Deficits
    if protein >= (3.0 if is_beverage else 12.0):
        score += 12.0
        positive_factors.append(
            {
                "polarity": "+",
                "factor": "Strong Protein Content",
                "detail": f"{round(protein, 1)}g protein {basis} supports satiety & muscle health",
            }
        )
    elif protein >= (1.5 if is_beverage else 5.0):
        score += 5.0
        positive_factors.append(
            {
                "polarity": "+",
                "factor": "Moderate Protein",
                "detail": f"{round(protein, 1)}g protein {basis} meets baseline standard",
            }
        )
    elif not is_whole_produce and not is_beverage and cal >= 120:
        score -= 6.0
        negative_factors.append(
            {
                "polarity": "-",
                "factor": "Low Protein Ratio",
                "detail": f"Only {round(protein, 1)}g protein {basis} (below 5g meal baseline)",
            }
        )

    fiber_base = 1.5 if is_beverage else 3.0
    if fiber >= fiber_base * 2.0:
        score += 11.0
        positive_factors.append(
            {
                "polarity": "+",
                "factor": "High Dietary Fiber",
                "detail": f"{round(fiber, 1)}g fiber {basis} supports digestion & glycemic control",
            }
        )
    elif fiber >= fiber_base:
        score += 6.0
        positive_factors.append(
            {
                "polarity": "+",
                "factor": "Source of Fiber",
                "detail": f"{round(fiber, 1)}g fiber {basis} meets FSSAI ≥{fiber_base:g}g standard",
            }
        )
    elif not is_beverage and carbs >= 20.0 and fiber < 2.0:
        score -= 7.0
        negative_factors.append(
            {
                "polarity": "-",
                "factor": "Low Fiber / Refined Carbs",
                "detail": f"Only {round(fiber, 1)}g fiber vs {round(carbs, 1)}g carbs {basis}",
            }
        )

    # 6. Processing (NOVA) & Whole Food bonus
    if nova_group == 4:
        score -= 14.0
        severe_red_flags += 1
        negative_factors.append(
            {
                "polarity": "-",
                "factor": "Ultra-Processed (NOVA 4)",
                "detail": "Industrial formulation with additives or refined ingredients",
            }
        )
    elif nova_group == 1 or is_whole_produce:
        score += 8.0
        positive_factors.append(
            {
                "polarity": "+",
                "factor": "Minimally Processed / Whole Food",
                "detail": "Retains natural micronutrients without heavy industrial refining",
            }
        )

    # 7. Age-based life-stage suitability factor (Minimum age 10 per Privacy Policy)
    age_bracket = age_bracket_short_label(parsed_age) if parsed_age is not None else None
    if parsed_age is not None and age_bracket is not None:
        factor_name = f"Age Factor (Age {parsed_age} · {age_bracket})"
        if parsed_age < 18:
            youth_penalty = 0.0
            youth_reasons: list[str] = []
            if sugar > severe_sugar and not is_whole_produce:
                youth_penalty += 6.0
                youth_reasons.append(f"excess sugar ({round(sugar, 1)}g {basis})")
            elif sugar > sugar_limit and not (is_whole_produce and sugar <= 16.0):
                youth_penalty += 3.0
                youth_reasons.append(f"elevated sugar ({round(sugar, 1)}g {basis})")
            if sodium > na_limit:
                youth_penalty += 4.0
                youth_reasons.append(f"high sodium ({int(round(sodium))}mg {basis})")
            if nova_group == 4:
                youth_penalty += 6.0
                youth_reasons.append("ultra-processed formulation")

            if youth_penalty > 0:
                score -= youth_penalty
                negative_factors.append(
                    {
                        "polarity": "-",
                        "factor": factor_name,
                        "detail": f"At age {parsed_age} ({age_bracket}), growth-stage nutrition benefits from limiting {', '.join(youth_reasons)}.",
                    }
                )
            elif (protein >= (2.0 if is_beverage else 10.0) or is_whole_produce or fiber >= fiber_base) and sugar <= sugar_limit and sodium <= na_limit:
                score += 4.0
                positive_factors.append(
                    {
                        "polarity": "+",
                        "factor": factor_name,
                        "detail": f"Supports growth-stage needs at age {parsed_age} with wholesome protein/fiber and controlled sugar & sodium.",
                    }
                )
            else:
                positive_factors.append(
                    {
                        "polarity": "+",
                        "factor": factor_name,
                        "detail": f"Evaluated for age {parsed_age} ({age_bracket}) growth-stage nutrition standards.",
                    }
                )
        elif parsed_age >= 65:
            senior_penalty = 0.0
            senior_reasons: list[str] = []
            if sodium > na_limit * 1.5:
                senior_penalty += 8.0
                senior_reasons.append(f"excess sodium ({int(round(sodium))}mg {basis})")
            elif sodium > na_limit:
                senior_penalty += 4.0
                senior_reasons.append(f"elevated sodium ({int(round(sodium))}mg {basis})")
            if sat_fat > sat_limit * 1.8:
                senior_penalty += 6.0
                senior_reasons.append(f"very high saturated fat ({round(sat_fat, 1)}g {basis})")
            elif sat_fat > sat_limit:
                senior_penalty += 4.0
                senior_reasons.append(f"elevated saturated fat ({round(sat_fat, 1)}g {basis})")
            if nova_group == 4:
                senior_penalty += 4.0
                senior_reasons.append("ultra-processed ingredients")
            if not is_beverage and carbs >= 20.0 and fiber < 2.0:
                senior_penalty += 3.0
                senior_reasons.append(f"low fiber ({round(fiber, 1)}g {basis})")

            if senior_penalty > 0:
                score -= senior_penalty
                negative_factors.append(
                    {
                        "polarity": "-",
                        "factor": factor_name,
                        "detail": f"At age {parsed_age} ({age_bracket}), cardiovascular, kidney & bone wellness favor limiting {', '.join(senior_reasons)}.",
                    }
                )
            elif (protein >= (1.5 if is_beverage else 5.0) or is_whole_produce) and sodium <= na_limit and sat_fat <= sat_limit:
                score += 5.0 if (protein >= (1.5 if is_beverage else 5.0) and (fiber >= fiber_base or is_whole_produce)) else 2.0
                positive_factors.append(
                    {
                        "polarity": "+",
                        "factor": factor_name,
                        "detail": f"Well-suited for age {parsed_age} ({age_bracket}): keeps sodium and saturated fat controlled while supporting muscle & digestive health.",
                    }
                )
            else:
                positive_factors.append(
                    {
                        "polarity": "+",
                        "factor": factor_name,
                        "detail": f"Evaluated for age {parsed_age} ({age_bracket}) nutrient sensitivity and portion balance.",
                    }
                )
        else:
            if comparison["concernExcessCount"] >= 2 or severe_red_flags > 0:
                score -= 2.0
                negative_factors.append(
                    {
                        "polarity": "-",
                        "factor": factor_name,
                        "detail": f"For adult maintenance at age {parsed_age} ({age_bracket}), multiple FSSAI excesses suggest enjoying only in modest portions.",
                    }
                )
            elif protein >= (1.5 if is_beverage else 5.0) and sugar <= sugar_limit and sodium <= na_limit:
                score += 2.0
                positive_factors.append(
                    {
                        "polarity": "+",
                        "factor": factor_name,
                        "detail": f"Matches {age_bracket} daily balance at age {parsed_age} with steady protein and controlled sugar & sodium.",
                    }
                )
            else:
                positive_factors.append(
                    {
                        "polarity": "+",
                        "factor": factor_name,
                        "detail": f"Evaluated against {age_bracket} FSSAI daily balance guidelines for age {parsed_age}.",
                    }
                )

    clamped_score = min(100, max(5, int(round(score))))
    major_excess_count = comparison["concernExcessCount"]

    if clamped_score >= 70 and severe_red_flags == 0 and major_excess_count <= 1:
        verdict = "Healthy"
    elif clamped_score >= 45 and severe_red_flags < 2 and major_excess_count < 3:
        verdict = "Moderately Healthy"
    else:
        verdict = "Unhealthy"

    # Build a crisp natural-language explanation citing the driving nutrition factors
    neg_names = [f["factor"].lower() for f in negative_factors[:3]]
    pos_names = [f["factor"].lower() for f in positive_factors[:3]]
    if verdict == "Healthy":
        pos_str = ", ".join(pos_names) if pos_names else "balanced macronutrients"
        summary = f"Healthy choice (Score {clamped_score}/100): driven by {pos_str} while staying within FSSAI {basis} sugar, saturated fat, and sodium limits."
    elif verdict == "Moderately Healthy":
        issue_str = ", ".join(neg_names) if neg_names else "moderate calorie density"
        good_str = f" Balanced by {', '.join(pos_names)}." if pos_names else ""
        summary = f"Moderately healthy (Score {clamped_score}/100): watch portion size due to {issue_str}.{good_str}"
    else:
        issue_str = ", ".join(neg_names) if neg_names else "multiple FSSAI nutrient excesses"
        summary = f"Unhealthy profile (Score {clamped_score}/100): heavily impacted by {issue_str} exceeding FSSAI {basis} benchmarks."

    if parsed_age is not None and age_bracket is not None:
        summary = f"For age {parsed_age} ({age_bracket}): {summary}"

    return {
        "healthEvaluation": {
            "verdict": verdict,
            "score": clamped_score,
            "summary": summary[:380],
            "positiveFactors": positive_factors[:7],
            "negativeFactors": negative_factors[:7],
        },
        "fssaiComparison": comparison,
        "fssaiIngredients": fssai_ingredients,
    }
