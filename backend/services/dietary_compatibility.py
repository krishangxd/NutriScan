"""
Deterministic Dietary, Allergen, Intolerance, and Medical Condition Compatibility Engine.
Runs strictly in Python without relying solely on LLM output.
"""

from __future__ import annotations

from typing import Any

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


def _match_terms(haystack: str, key: str) -> str | None:
    normalized = key.strip().lower()
    if not normalized:
        return None
    terms = [normalized] + ALLERGEN_SYNONYMS.get(normalized, [])
    for term in terms:
        if len(term) >= 3 and term in haystack:
            return term
    return None


def evaluate_recipe_compatibility(
    *,
    title: str,
    ingredients: list[dict[str, Any]],
    nutrition: dict[str, Any],
    profile: dict[str, Any],
) -> dict[str, Any]:
    warnings: list[dict[str, str]] = []
    if not profile or not profile.get("enabled"):
        return {"isSafeToRecommend": True, "warnings": warnings}

    allergies = [str(x) for x in (profile.get("allergies") or []) if str(x).strip()]
    intolerances = [str(x) for x in (profile.get("intolerances") or []) if str(x).strip()]
    dietary_prefs = [str(x) for x in (profile.get("dietaryPreferences") or []) if str(x).strip()]
    medical_conditions = [str(x) for x in (profile.get("medicalConditions") or []) if str(x).strip()]
    custom_restrictions = [str(x) for x in (profile.get("customRestrictions") or []) if str(x).strip()]

    haystack = " ".join(
        [title]
        + [
            f"{ing.get('name', '')} {ing.get('quantity', '')}"
            for ing in ingredients
            if isinstance(ing, dict)
        ]
    ).lower()

    blocked = False

    # 1. Strict allergen exclusion
    for allergen in allergies:
        hit = _match_terms(haystack, allergen)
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
        hit = _match_terms(haystack, intolerance)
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

    # 3. Dietary preferences
    prefs_lower = [p.lower() for p in dietary_prefs]
    if "vegan" in prefs_lower:
        hit = next((t for t in ANIMAL_PRODUCT_TERMS if t in haystack), None)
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
        non_veg = MEAT_TERMS + ALLERGEN_SYNONYMS["fish"] + ALLERGEN_SYNONYMS["shellfish"]
        hit = next((t for t in non_veg if t in haystack), None)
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
        hit = next((t for t in MEAT_TERMS if t in haystack), None)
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

    sodium_mg = nutrition.get("sodiumMg")
    carbs_g = nutrition.get("carbsGrams") or 0
    fiber_g = nutrition.get("fiberGrams") or 0

    # 4. Medical condition guardrails
    for raw_cond in medical_conditions:
        cond = raw_cond.lower()
        if "celiac" in cond:
            hit = _match_terms(haystack, "gluten")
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
            sugar_hit = next((t for t in HIGH_SUGAR_TERMS if t in haystack), None)
            if sugar_hit:
                blocked = True
                warnings.append(
                    {
                        "severity": "block",
                        "category": "medical_condition",
                        "label": "Blood-sugar conflict",
                        "detail": f'Contains "{sugar_hit}", excluded to align with glycemic management.',
                    }
                )
            elif carbs_g > 65 and fiber_g < 5:
                warnings.append(
                    {
                        "severity": "warning",
                        "category": "medical_condition",
                        "label": "Monitor glycemic portion",
                        "detail": f"Estimated {carbs_g}g carbs with {fiber_g}g fiber. Consider a smaller portion or extra leafy greens.",
                    }
                )

        if any(k in cond for k in ("hypertension", "high bp", "heart")):
            if isinstance(sodium_mg, (int, float)) and sodium_mg > 700:
                blocked = True
                warnings.append(
                    {
                        "severity": "block",
                        "category": "medical_condition",
                        "label": "High sodium excluded",
                        "detail": f"Estimated ~{int(sodium_mg)}mg sodium exceeds low-sodium guidance for blood pressure/heart care.",
                    }
                )
            elif isinstance(sodium_mg, (int, float)) and sodium_mg > 500:
                warnings.append(
                    {
                        "severity": "warning",
                        "category": "medical_condition",
                        "label": "Watch added salt",
                        "detail": f"Estimated ~{int(sodium_mg)}mg sodium per serving. Use herbs or lemon instead of extra salt.",
                    }
                )

        if any(k in cond for k in ("gout", "uric")):
            purine_hit = next((t for t in HIGH_PURINE_TERMS if t in haystack), None)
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
            if isinstance(sodium_mg, (int, float)) and sodium_mg > 600:
                blocked = True
                warnings.append(
                    {
                        "severity": "block",
                        "category": "medical_condition",
                        "label": "Kidney-friendly sodium limit",
                        "detail": f"Estimated ~{int(sodium_mg)}mg sodium is too high for kidney-conscious guidance.",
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
            reflux_hit = next((t for t in REFLUX_TRIGGER_TERMS if t in haystack), None)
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

    # 5. Custom restrictions
    if custom_restrictions:
        if any("sodium" in r.lower() for r in custom_restrictions):
            if isinstance(sodium_mg, (int, float)) and sodium_mg > 650:
                blocked = True
                warnings.append(
                    {
                        "severity": "block",
                        "category": "restriction",
                        "label": "Higher estimated sodium",
                        "detail": f"Estimated ~{int(sodium_mg)}mg sodium conflicts with your low-sodium restriction.",
                    }
                )

    return {"isSafeToRecommend": not blocked, "warnings": warnings}
