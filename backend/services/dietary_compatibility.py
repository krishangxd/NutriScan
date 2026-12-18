"""
Deterministic Dietary, Allergen, Intolerance, Nutrition Threshold, and Medical Condition Compatibility Engine.
Runs strictly in Python with word-boundary and plant-alternative/free-from disambiguation.
"""

from __future__ import annotations

import re
from typing import Any

from backend.services.fssai_standards import parse_optional_user_age

ALLERGEN_SYNONYMS: dict[str, list[str]] = {
    "tree nuts": [
        "almond",
        "walnut",
        "cashew",
        "pecan",
        "pistachio",
        "hazelnut",
        "macadamia",
        "brazil nut",
        "pine nut",
        "pesto",
        "marzipan",
        "praline",
        "nut butter",
    ],
    "peanuts": ["peanut", "groundnut", "satay", "arachis"],
    "shellfish": [
        "shrimp",
        "prawn",
        "crab",
        "lobster",
        "scallop",
        "clam",
        "mussel",
        "oyster",
        "crayfish",
        "krill",
    ],
    "fish": [
        "salmon",
        "tuna",
        "cod",
        "trout",
        "halibut",
        "sardine",
        "anchovy",
        "anchovies",
        "mackerel",
        "tilapia",
        "fish sauce",
        "worcestershire",
    ],
    "dairy": [
        "milk",
        "cheese",
        "butter",
        "cream",
        "yogurt",
        "yoghurt",
        "whey",
        "casein",
        "ghee",
        "parmesan",
        "mozzarella",
        "cheddar",
        "ricotta",
        "kefir",
        "lactose",
    ],
    "lactose": [
        "milk",
        "cream",
        "yogurt",
        "yoghurt",
        "ice cream",
        "ricotta",
        "soft cheese",
        "whey",
    ],
    "eggs": ["egg", "mayonnaise", "aioli", "meringue", "albumin"],
    "gluten": [
        "wheat",
        "flour",
        "bread",
        "sourdough",
        "pasta",
        "noodle",
        "barley",
        "rye",
        "couscous",
        "farro",
        "seitan",
        "soy sauce",
        "panko",
        "breadcrumbs",
    ],
    "wheat": [
        "wheat",
        "flour",
        "bread",
        "sourdough",
        "pasta",
        "couscous",
        "farro",
        "breadcrumbs",
    ],
    "soy": ["soy", "tofu", "tempeh", "edamame", "miso", "tamari", "shoyu"],
    "sesame": ["sesame", "tahini", "halva", "gomashio", "hummus"],
}

MEAT_TERMS = [
    "chicken",
    "beef",
    "pork",
    "lamb",
    "turkey",
    "bacon",
    "sausage",
    "ham",
    "steak",
    "duck",
    "prosciutto",
    "mutton",
]

HIGH_PURINE_TERMS = [
    "liver",
    "kidney",
    "anchovy",
    "anchovies",
    "sardine",
    "mackerel",
    "herring",
    "mussel",
    "scallop",
    "shrimp",
    "prawn",
    "crab",
    "bacon",
]

HIGH_SUGAR_TERMS = [
    "white sugar",
    "brown sugar",
    "corn syrup",
    "frosting",
    "caramel",
    "candy",
    "sweetened condensed",
    "cake",
    "donut",
    "doughnut",
]

REFLUX_TRIGGER_TERMS = [
    "habanero",
    "ghost pepper",
    "cayenne",
    "hot sauce",
    "chili oil",
    "deep-fried",
    "deep fried",
]

ANIMAL_PRODUCT_TERMS = (
    MEAT_TERMS
    + ALLERGEN_SYNONYMS["fish"]
    + ALLERGEN_SYNONYMS["shellfish"]
    + ALLERGEN_SYNONYMS["dairy"]
    + ALLERGEN_SYNONYMS["eggs"]
    + ["honey", "gelatin"]
)

_FREE_FROM_RE = re.compile(
    r"\b(?:dairy|milk|lactose|gluten|wheat|tree[\s-]nut|peanut|nut|egg|soy|sugar|grain|meat|fish|shellfish)[\s-]+free\b",
    re.IGNORECASE,
)
_PLANT_DAIRY_RE = re.compile(
    r"\b(?:almond|oat|soy|soya|coconut|rice|cashew|hemp|flax|pea|macadamia|plant[\s-]?based|vegan|dairy[\s-]?free)\s+"
    r"(?:milk|cream|yogurt|yoghurt|cheese|butter|ice[\s-]cream)\b"
    r"|\b(?:peanut|almond|cashew|sunflower|sun|tahini|apple|cocoa|shea|nut)\s+butter\b",
    re.IGNORECASE,
)
_NUT_LOOKALIKE_RE = re.compile(r"\b(?:coconut|butternut|nutmeg|doughnut|donut)\b", re.IGNORECASE)


def _contains_term(haystack: str, term: str) -> bool:
    clean = term.strip().lower()
    if len(clean) < 2:
        return False
    # Allow optional trailing s/es for count nouns (e.g. egg -> eggs, walnut -> walnuts)
    pattern = rf"(?<![a-z0-9]){re.escape(clean)}(?:e?s)?(?![a-z0-9])"
    return bool(re.search(pattern, haystack))


def _strip_free_from(text: str) -> str:
    return _FREE_FROM_RE.sub(" ", text)


def _prepare_haystack(raw_haystack: str, *, mode: str) -> str:
    """
    Normalizes ingredient text according to the check category so we don't cause
    false positives (e.g. 'eggplant' for 'eggs', 'peanut butter' for 'dairy', 'coconut' for 'tree nuts').
    """
    cleaned = raw_haystack
    if mode in ("dairy", "lactose", "vegan"):
        cleaned = _PLANT_DAIRY_RE.sub(" plant alternative ", cleaned)
    cleaned = _strip_free_from(cleaned)
    if mode in ("tree nuts", "nut"):
        cleaned = _NUT_LOOKALIKE_RE.sub(" ", cleaned)
    if mode == "gluten":
        cleaned = re.sub(r"\bcauliflower\b", " floret ", cleaned, flags=re.IGNORECASE)
    return cleaned


def _match_terms(raw_haystack: str, key: str) -> str | None:
    normalized = key.strip().lower()
    if not normalized:
        return None
    mode = (
        "dairy"
        if normalized in ("dairy", "milk")
        else "lactose"
        if normalized == "lactose"
        else "tree nuts"
        if normalized in ("tree nuts", "tree nut", "nuts", "nut")
        else "gluten"
        if normalized in ("gluten", "wheat")
        else "default"
    )
    haystack = _prepare_haystack(raw_haystack, mode=mode)
    terms = [normalized] + ALLERGEN_SYNONYMS.get(normalized, [])
    for term in terms:
        if len(term) >= 3 and _contains_term(haystack, term):
            return term
    return None


def _match_any_term(haystack: str, terms: list[str]) -> str | None:
    for term in terms:
        if _contains_term(haystack, term):
            return term
    return None


def _opt_positive_float(val: Any) -> float | None:
    if val is None or val == "":
        return None
    try:
        n = float(val)
        return n if n > 0 else None
    except (TypeError, ValueError):
        return None


def evaluate_recipe_compatibility(
    *,
    title: str,
    ingredients: list[dict[str, Any]],
    nutrition: dict[str, Any],
    profile: dict[str, Any],
    thresholds: dict[str, Any] | None = None,
    strict_thresholds: bool = False,
) -> dict[str, Any]:
    warnings: list[dict[str, str]] = []
    merged_thresholds: dict[str, Any] = {}
    if isinstance(profile, dict):
        merged_thresholds.update(profile)
    if isinstance(thresholds, dict):
        merged_thresholds.update(thresholds)

    max_calories = _opt_positive_float(merged_thresholds.get("maxCaloriesPerServing"))
    max_sugar = _opt_positive_float(merged_thresholds.get("maxSugarGrams"))
    max_carbs = _opt_positive_float(merged_thresholds.get("maxCarbsGrams"))
    max_sodium = _opt_positive_float(merged_thresholds.get("maxSodiumMg"))
    max_sat_fat = _opt_positive_float(merged_thresholds.get("maxSaturatedFatGrams"))

    calories = float(nutrition.get("calories") or 0)
    sugar_g = float(nutrition.get("sugarGrams") or 0)
    carbs_g = float(nutrition.get("carbsGrams") or 0)
    fiber_g = float(nutrition.get("fiberGrams") or 0)
    sat_fat_g = float(nutrition.get("saturatedFatGrams") or 0)
    sodium_mg = nutrition.get("sodiumMg")

    blocked = False
    profile_enabled = bool(profile and profile.get("enabled"))

    raw_haystack = " ".join(
        [title]
        + [
            f"{ing.get('name', '')} {ing.get('quantity', '')}"
            for ing in ingredients
            if isinstance(ing, dict)
        ]
    ).lower()

    if profile_enabled:
        allergies = [str(x) for x in (profile.get("allergies") or []) if str(x).strip()]
        intolerances = [str(x) for x in (profile.get("intolerances") or []) if str(x).strip()]
        dietary_prefs = [str(x) for x in (profile.get("dietaryPreferences") or []) if str(x).strip()]
        medical_conditions = [str(x) for x in (profile.get("medicalConditions") or []) if str(x).strip()]
        custom_restrictions = [str(x) for x in (profile.get("customRestrictions") or []) if str(x).strip()]

        # 1. Strict allergen exclusion
        for allergen in allergies:
            hit = _match_terms(raw_haystack, allergen)
            if hit:
                blocked = True
                warnings.append(
                    {
                        "severity": "block",
                        "category": "allergen",
                        "label": f"Allergen detected: {allergen}",
                        "detail": f'Ingredient list references "{hit}", which conflicts with your declared {allergen} allergy.',
                    }
                )

        if allergies and not blocked:
            warnings.append(
                {
                    "severity": "info",
                    "category": "cross_contact",
                    "label": "Cross-contact verification",
                    "detail": f"No direct {', '.join(allergies)} listed. Always verify packaged labels for shared-facility cross-contact warnings.",
                }
            )

        # 2. Intolerances
        for intolerance in intolerances:
            hit = _match_terms(raw_haystack, intolerance)
            if hit:
                blocked = True
                warnings.append(
                    {
                        "severity": "block",
                        "category": "intolerance",
                        "label": f"Intolerance conflict: {intolerance}",
                        "detail": f'Contains "{hit}", which conflicts with your {intolerance} intolerance.',
                    }
                )

        # 3. Dietary preferences (plant-milk & dairy-free safe)
        prefs_lower = [p.lower() for p in dietary_prefs]
        if "vegan" in prefs_lower:
            vegan_haystack = _prepare_haystack(raw_haystack, mode="vegan")
            hit = _match_any_term(vegan_haystack, ANIMAL_PRODUCT_TERMS)
            if hit:
                blocked = True
                warnings.append(
                    {
                        "severity": "block",
                        "category": "preference",
                        "label": "Non-vegan ingredient",
                        "detail": f'Contains "{hit}", excluded by your Vegan preference.',
                    }
                )
        elif "vegetarian" in prefs_lower:
            veg_haystack = _strip_free_from(raw_haystack)
            non_veg = MEAT_TERMS + ALLERGEN_SYNONYMS["fish"] + ALLERGEN_SYNONYMS["shellfish"]
            hit = _match_any_term(veg_haystack, non_veg)
            if hit:
                blocked = True
                warnings.append(
                    {
                        "severity": "block",
                        "category": "preference",
                        "label": "Non-vegetarian ingredient",
                        "detail": f'Contains "{hit}", excluded by your Vegetarian preference.',
                    }
                )
        elif "pescatarian" in prefs_lower:
            pesc_haystack = _strip_free_from(raw_haystack)
            hit = _match_any_term(pesc_haystack, MEAT_TERMS)
            if hit:
                blocked = True
                warnings.append(
                    {
                        "severity": "block",
                        "category": "preference",
                        "label": "Non-pescatarian ingredient",
                        "detail": f'Contains "{hit}", excluded by your Pescatarian preference.',
                    }
                )

        # 4. Medical condition guardrails (honoring user thresholds when tighter)
        clean_haystack = _strip_free_from(raw_haystack)
        for raw_cond in medical_conditions:
            cond = raw_cond.lower()
            if "celiac" in cond:
                hit = _match_terms(raw_haystack, "gluten")
                if hit:
                    blocked = True
                    warnings.append(
                        {
                            "severity": "block",
                            "category": "medical_condition",
                            "label": "Celiac Disease conflict",
                            "detail": f'Contains "{hit}" (gluten), strictly excluded for Celiac Disease.',
                        }
                    )

            if any(k in cond for k in ("diabetes", "pcos", "insulin")):
                sugar_hit = _match_any_term(clean_haystack, HIGH_SUGAR_TERMS)
                sugar_limit = min(22.0, max_sugar) if max_sugar else 22.0
                carb_limit = min(65.0, max_carbs) if max_carbs else 65.0
                if sugar_hit or sugar_g > sugar_limit:
                    blocked = True
                    reason = (
                        f'Contains "{sugar_hit}"'
                        if sugar_hit
                        else f"Estimated {round(sugar_g, 1)}g sugar exceeds glycemic limit ({int(sugar_limit)}g)"
                    )
                    warnings.append(
                        {
                            "severity": "block",
                            "category": "medical_condition",
                            "label": "Blood-sugar conflict",
                            "detail": f"{reason}, excluded to align with glycemic management.",
                        }
                    )
                elif carbs_g > carb_limit and fiber_g < 5:
                    warnings.append(
                        {
                            "severity": "warning",
                            "category": "medical_condition",
                            "label": "Monitor glycemic portion",
                            "detail": f"Estimated {round(carbs_g, 1)}g carbs with {round(fiber_g, 1)}g fiber. Consider a smaller portion or extra leafy greens.",
                        }
                    )

            if any(k in cond for k in ("hypertension", "high bp", "heart")):
                sodium_block = min(700.0, max_sodium) if max_sodium else 700.0
                sodium_warn = min(500.0, sodium_block * 0.78)
                if isinstance(sodium_mg, (int, float)) and sodium_mg > sodium_block:
                    blocked = True
                    warnings.append(
                        {
                            "severity": "block",
                            "category": "medical_condition",
                            "label": "High sodium excluded",
                            "detail": f"Estimated ~{int(sodium_mg)}mg sodium exceeds your {int(sodium_block)}mg blood pressure/heart limit.",
                        }
                    )
                elif isinstance(sodium_mg, (int, float)) and sodium_mg > sodium_warn:
                    warnings.append(
                        {
                            "severity": "warning",
                            "category": "medical_condition",
                            "label": "Watch added salt",
                            "detail": f"Estimated ~{int(sodium_mg)}mg sodium per serving. Use herbs or lemon instead of extra salt.",
                        }
                    )

            if any(k in cond for k in ("cholesterol", "heart", "fatty liver")):
                sat_limit = min(10.0, max_sat_fat) if max_sat_fat else 10.0
                if sat_fat_g > sat_limit:
                    warnings.append(
                        {
                            "severity": "warning",
                            "category": "medical_condition",
                            "label": "Higher saturated fat",
                            "detail": f"Estimated ~{round(sat_fat_g, 1)}g saturated fat exceeds heart/liver-friendly target ({int(sat_limit)}g).",
                        }
                    )

            if any(k in cond for k in ("gout", "uric")):
                purine_hit = _match_any_term(clean_haystack, HIGH_PURINE_TERMS)
                if purine_hit:
                    blocked = True
                    warnings.append(
                        {
                            "severity": "block",
                            "category": "medical_condition",
                            "label": "High-purine ingredient excluded",
                            "detail": f'Contains "{purine_hit}", excluded for Gout / high uric acid management.',
                        }
                    )

            if any(k in cond for k in ("kidney", "ckd")):
                ckd_sodium = min(600.0, max_sodium) if max_sodium else 600.0
                if isinstance(sodium_mg, (int, float)) and sodium_mg > ckd_sodium:
                    blocked = True
                    warnings.append(
                        {
                            "severity": "block",
                            "category": "medical_condition",
                            "label": "Kidney-friendly sodium limit",
                            "detail": f"Estimated ~{int(sodium_mg)}mg sodium exceeds your {int(ckd_sodium)}mg kidney-conscious threshold.",
                        }
                    )
                else:
                    warnings.append(
                        {
                            "severity": "info",
                            "category": "medical_condition",
                            "label": "Kidney care reminder",
                            "detail": "Verify potassium and phosphorus portions against your nephrology dietitian plan.",
                        }
                    )

            if any(k in cond for k in ("gerd", "reflux")):
                reflux_hit = _match_any_term(clean_haystack, REFLUX_TRIGGER_TERMS)
                if reflux_hit:
                    blocked = True
                    warnings.append(
                        {
                            "severity": "block",
                            "category": "medical_condition",
                            "label": "Acid reflux trigger excluded",
                            "detail": f'Contains "{reflux_hit}", excluded for GERD / acid reflux comfort.',
                        }
                    )

        # 5. Custom restrictions (expanded beyond sodium)
        for restriction in custom_restrictions:
            low_r = restriction.lower().strip()
            if not low_r:
                continue
            if "sodium" in low_r or "salt" in low_r:
                limit_val = min(650.0, max_sodium) if max_sodium else 650.0
                if isinstance(sodium_mg, (int, float)) and sodium_mg > limit_val:
                    blocked = True
                    warnings.append(
                        {
                            "severity": "block",
                            "category": "restriction",
                            "label": "Sodium restriction exceeded",
                            "detail": f"Estimated ~{int(sodium_mg)}mg sodium exceeds {int(limit_val)}mg ({restriction}).",
                        }
                    )
            elif "sugar" in low_r:
                sugar_hit = _match_any_term(clean_haystack, HIGH_SUGAR_TERMS)
                limit_val = min(15.0, max_sugar) if max_sugar else 15.0
                if sugar_hit or sugar_g > limit_val:
                    blocked = True
                    warnings.append(
                        {
                            "severity": "block",
                            "category": "restriction",
                            "label": "Sugar restriction exceeded",
                            "detail": f"Estimated ~{round(sugar_g, 1)}g sugar conflicts with your {restriction} restriction.",
                        }
                    )
            elif "keto" in low_r or "low carb" in low_r or "low-carb" in low_r:
                limit_val = 25.0 if "keto" in low_r else (min(40.0, max_carbs) if max_carbs else 40.0)
                if carbs_g > limit_val:
                    blocked = True
                    warnings.append(
                        {
                            "severity": "block",
                            "category": "restriction",
                            "label": "Carb restriction exceeded",
                            "detail": f"Estimated ~{round(carbs_g, 1)}g carbs exceeds {int(limit_val)}g ({restriction}).",
                        }
                    )
            elif "fat" in low_r or "heart-conscious" in low_r:
                limit_val = min(8.0, max_sat_fat) if max_sat_fat else 8.0
                if sat_fat_g > limit_val:
                    blocked = True
                    warnings.append(
                        {
                            "severity": "block",
                            "category": "restriction",
                            "label": "Saturated fat restriction exceeded",
                            "detail": f"Estimated ~{round(sat_fat_g, 1)}g saturated fat exceeds {int(limit_val)}g ({restriction}).",
                        }
                    )
            elif "fiber" in low_r:
                if fiber_g < 4:
                    warnings.append(
                        {
                            "severity": "warning",
                            "category": "restriction",
                            "label": "Lower fiber content",
                            "detail": f"Estimated {round(fiber_g, 1)}g fiber; consider adding vegetables, beans, or whole grains.",
                        }
                    )
            elif "calorie" in low_r:
                limit_val = min(500.0, max_calories) if max_calories else 500.0
                if calories > limit_val:
                    blocked = True
                    warnings.append(
                        {
                            "severity": "block",
                            "category": "restriction",
                            "label": "Calorie restriction exceeded",
                            "detail": f"Estimated {int(calories)} kcal exceeds {int(limit_val)} kcal ({restriction}).",
                        }
                    )
            else:
                # Treat custom entry like "No Mushroom" / "Avoid Cilantro" / "Onion" as excluded ingredient
                cleaned_term = re.sub(r"^(?:no|avoid|without|exclude)\s+", "", low_r).strip()
                if len(cleaned_term) >= 3:
                    hit = _match_terms(raw_haystack, cleaned_term)
                    if hit:
                        blocked = True
                        warnings.append(
                            {
                                "severity": "block",
                                "category": "restriction",
                                "label": f"Custom restriction: {restriction}",
                                "detail": f'Contains "{hit}", excluded by your custom restriction.',
                            }
                        )

    # 6. User Nutrition Threshold Checks (applies whenever thresholds or strict_thresholds are active)
    threshold_specs = [
        ("Calories", calories, max_calories, "kcal"),
        ("Sugar", sugar_g, max_sugar, "g"),
        ("Carbs", carbs_g, max_carbs, "g"),
        ("Sodium", float(sodium_mg) if isinstance(sodium_mg, (int, float)) else 0.0, max_sodium, "mg"),
        ("Saturated fat", sat_fat_g, max_sat_fat, "g"),
    ]
    for label, actual, limit, unit in threshold_specs:
        if limit is None or actual <= 0:
            continue
        if actual > limit:
            sev = "block" if strict_thresholds else "warning"
            if strict_thresholds:
                blocked = True
            detail = (
                f"{label} (~{int(round(actual))}{unit}) exceeds your {int(round(limit))}{unit} serving threshold."
            )
            if not any(w["detail"] == detail for w in warnings):
                warnings.append(
                    {
                        "severity": sev,
                        "category": "restriction",
                        "label": f"{label} threshold exceeded",
                        "detail": detail,
                    }
                )

    # 7. Age-Aware Life-Stage Nutrition Checks (Minimum age 10 per Privacy Policy)
    user_age = parse_optional_user_age(profile.get("age")) if isinstance(profile, dict) else None
    if user_age is not None:
        sodium_val = float(sodium_mg) if isinstance(sodium_mg, (int, float)) else 0.0
        if user_age < 18:
            caffeine_hit = _match_any_term(
                raw_haystack,
                ["espresso", "coffee", "cold brew", "matcha", "energy drink"],
            )
            if caffeine_hit:
                warnings.append(
                    {
                        "severity": "warning",
                        "category": "preference",
                        "label": f"Youth caffeine note (Age {user_age})",
                        "detail": f'Contains "{caffeine_hit}"; limit concentrated caffeine during Youth (10–17) years.',
                    }
                )
            if sugar_g > 22.0 or sodium_val > 750.0:
                warnings.append(
                    {
                        "severity": "warning",
                        "category": "restriction",
                        "label": f"Youth nutrition balance (Age {user_age})",
                        "detail": f"Estimated ~{round(sugar_g, 1)}g sugar and ~{int(round(sodium_val))}mg sodium per serving; keep portions moderate for Youth (10–17) nutrition.",
                    }
                )
        elif user_age >= 65:
            if sodium_val > 550.0:
                warnings.append(
                    {
                        "severity": "warning",
                        "category": "restriction",
                        "label": f"Senior sodium watch (Age {user_age})",
                        "detail": f"Estimated ~{int(round(sodium_val))}mg sodium per serving; seniors (65+) benefit from lower per-meal sodium to support blood pressure and kidney health.",
                    }
                )
            if sat_fat_g > 8.0:
                warnings.append(
                    {
                        "severity": "warning",
                        "category": "restriction",
                        "label": f"Senior saturated fat watch (Age {user_age})",
                        "detail": f"Estimated ~{round(sat_fat_g, 1)}g saturated fat per serving; consider lighter fats for cardiovascular support at age {user_age}.",
                    }
                )

    return {"isSafeToRecommend": not blocked, "warnings": warnings}
