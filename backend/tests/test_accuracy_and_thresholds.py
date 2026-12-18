import sys
import unittest
from pathlib import Path

# Ensure workspace root is importable when running unittest directly
ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.services.dietary_compatibility import evaluate_recipe_compatibility
from backend.services.food_intelligence import (
    enforce_medical_verdict_accuracy,
    evaluate_threshold_alerts,
    evaluate_uncertainty,
    reconcile_macro_calories,
)
from backend.services.barcode_intelligence import (
    _parse_serving_grams,
    _scale_nutrients_per_serving,
)
from backend.services.recipe_intelligence import calibrate_recipe_scores


class TestDietaryCompatibilityAccuracy(unittest.TestCase):
    def test_word_boundary_and_lookalike_disambiguation(self):
        # Roasted eggplant + coconut rice + almond milk + champagne + gluten-free soy sauce
        # Should NOT false-positive on Eggs, Tree Nuts, Dairy, Ham/Vegetarian, or Gluten!
        profile = {
            "enabled": True,
            "allergies": ["Eggs", "Tree Nuts", "Dairy", "Gluten"],
            "dietaryPreferences": ["Vegan"],
            "medicalConditions": ["Celiac Disease"],
        }
        ingredients = [
            {"name": "Roasted Eggplant", "quantity": "200g"},
            {"name": "Coconut Milk", "quantity": "150ml"},
            {"name": "Gluten-Free Tamari", "quantity": "1 tbsp"},
            {"name": "Dairy-Free Butter", "quantity": "1 tsp"},
            {"name": "Champagne Vinegar", "quantity": "1 tbsp"},
            {"name": "Nut-Free Granola", "quantity": "30g"},
        ]
        res = evaluate_recipe_compatibility(
            title="Roasted Eggplant Coconut Curry",
            ingredients=ingredients,
            nutrition={
                "calories": 380,
                "proteinGrams": 12,
                "carbsGrams": 42,
                "sugarGrams": 6,
                "fatGrams": 16,
                "saturatedFatGrams": 4,
                "fiberGrams": 7,
                "sodiumMg": 420,
            },
            profile=profile,
        )
        self.assertTrue(
            res["isSafeToRecommend"],
            f"Unexpected safety block: {res['warnings']}",
        )

    def test_real_allergens_and_strict_thresholds_block_properly(self):
        profile = {
            "enabled": True,
            "allergies": ["Peanuts"],
            "customRestrictions": ["Keto"],
        }
        res_allergen = evaluate_recipe_compatibility(
            title="Thai Satay Noodle Bowl",
            ingredients=[{"name": "Peanut butter", "quantity": "2 tbsp"}],
            nutrition={"calories": 420, "carbsGrams": 12, "sugarGrams": 3, "sodiumMg": 400},
            profile=profile,
        )
        self.assertFalse(res_allergen["isSafeToRecommend"])

        res_keto = evaluate_recipe_compatibility(
            title="Sweet Berry Oats",
            ingredients=[{"name": "Rolled oats", "quantity": "1 cup"}],
            nutrition={"calories": 390, "carbsGrams": 52, "sugarGrams": 10, "sodiumMg": 120},
            profile={"enabled": True, "customRestrictions": ["Keto"]},
        )
        self.assertFalse(res_keto["isSafeToRecommend"])

        res_caps = evaluate_recipe_compatibility(
            title="Teriyaki Salmon",
            ingredients=[{"name": "Salmon fillet", "quantity": "150g"}],
            nutrition={
                "calories": 520,
                "carbsGrams": 30,
                "sugarGrams": 18,
                "sodiumMg": 920,
                "saturatedFatGrams": 5,
            },
            profile={"enabled": True},
            thresholds={"maxSodiumMg": 600, "maxSugarGrams": 15},
            strict_thresholds=True,
        )
        self.assertFalse(res_caps["isSafeToRecommend"])
        labels = [w["label"] for w in res_caps["warnings"]]
        self.assertIn("Sugar threshold exceeded", labels)
        self.assertIn("Sodium threshold exceeded", labels)


class TestNutritionAccuracyAndThresholds(unittest.TestCase):
    def test_reconcile_macro_calories_fixes_severe_mismatch(self):
        # 20g protein (80) + 40g carbs w/ 4g fiber (144 + 8 = 152) + 10g fat (90) = 322 kcal
        reconciled = reconcile_macro_calories(
            {
                "calories": 850,  # unrealistically high LLM hallucination
                "proteinGrams": 20,
                "carbsGrams": 40,
                "fiberGrams": 4,
                "sugarGrams": 48,  # impossible sugar > carbs
                "fatGrams": 10,
                "saturatedFatGrams": 15,  # impossible sat fat > fat
            }
        )
        self.assertEqual(reconciled["calories"], 322)
        self.assertEqual(reconciled["sugarGrams"], 40.0)
        self.assertEqual(reconciled["saturatedFatGrams"], 10.0)

    def test_evaluate_threshold_alerts_and_confidence_floor(self):
        alerts = evaluate_threshold_alerts(
            {
                "calories": 640,  # near 700
                "sugarGrams": 32,  # exceeded 25
                "carbsGrams": 50,
                "sodiumMg": 810,  # exceeded 650
                "saturatedFatGrams": 11,  # near 12
            },
            {
                "maxCaloriesPerServing": 700,
                "maxSugarGrams": 25,
                "maxCarbsGrams": 75,
                "maxSodiumMg": 650,
                "maxSaturatedFatGrams": 12,
            },
            basis_label="per serving",
        )
        statuses = {a["metric"]: a["status"] for a in alerts}
        self.assertEqual(statuses.get("calories"), "near")
        self.assertEqual(statuses.get("sugarGrams"), "exceeded")
        self.assertEqual(statuses.get("sodiumMg"), "exceeded")
        self.assertEqual(statuses.get("saturatedFatGrams"), "near")
        self.assertNotIn("carbsGrams", statuses)

        unc = evaluate_uncertainty(
            food_name="Fresh Berries",
            classification_confidence=72,
            abnormalities=[],
            user_context={},  # -14 penalty => 58%
            min_confidence_threshold=70,
        )
        self.assertEqual(unc["confidenceScore"], 58)
        self.assertTrue(unc["belowConfidenceThreshold"])

    def test_enforce_medical_verdict_accuracy(self):
        calibrated = enforce_medical_verdict_accuracy(
            [
                {"condition": "Type 2 Diabetes", "verdict": "Generally compatible", "reason": "Tastes good."},
                {"condition": "Hypertension (High BP)", "verdict": "Generally compatible", "reason": "Savory."},
            ],
            {"sugarGrams": 36, "carbsGrams": 42, "fiberGrams": 1, "sodiumMg": 820, "saturatedFatGrams": 4},
        )
        self.assertEqual(calibrated[0]["verdict"], "Generally avoid")
        self.assertEqual(calibrated[1]["verdict"], "Generally avoid")


class TestBarcodeAndRecipeCalibration(unittest.TestCase):
    def test_parse_serving_grams_and_scaling(self):
        self.assertEqual(_parse_serving_grams("2 tbsp (30 g)"), 30.0)
        self.assertEqual(_parse_serving_grams("250ml"), 250.0)
        self.assertIsNone(_parse_serving_grams("1 piece"))

        per_srv = _scale_nutrients_per_serving(
            {
                "calories": 500,
                "proteinGrams": 10.0,
                "carbsGrams": 60.0,
                "sugarGrams": 50.0,
                "fatGrams": 24.0,
                "saturatedFatGrams": 10.0,
                "fiberGrams": 4.0,
                "sodiumMg": 400,
                "saltGrams": 1.0,
            },
            30.0,
        )
        self.assertEqual(per_srv["calories"], 150)
        self.assertEqual(per_srv["sugarGrams"], 15.0)
        self.assertEqual(per_srv["sodiumMg"], 120)

    def test_calibrate_recipe_scores_penalizes_threshold_excess(self):
        healthy_h, _ = calibrate_recipe_scores(
            ai_health_score=85,
            ai_taste_score=80,
            nutrition={
                "calories": 440,
                "proteinGrams": 30,
                "fiberGrams": 9,
                "sugarGrams": 5,
                "sodiumMg": 360,
                "saturatedFatGrams": 3,
            },
            warnings=[],
            available_count=4,
            total_ingredients=5,
            prep_minutes=20,
            profile={"proteinTargetGrams": 75, "fiberTargetGrams": 28},
            thresholds={"maxCaloriesPerServing": 700, "maxSugarGrams": 25, "maxSodiumMg": 650, "maxSaturatedFatGrams": 12},
        )
        unhealthy_h, _ = calibrate_recipe_scores(
            ai_health_score=85,
            ai_taste_score=80,
            nutrition={
                "calories": 950,
                "proteinGrams": 12,
                "fiberGrams": 1,
                "sugarGrams": 42,
                "sodiumMg": 1300,
                "saturatedFatGrams": 22,
            },
            warnings=[{"severity": "warning"}],
            available_count=1,
            total_ingredients=5,
            prep_minutes=45,
            profile={"proteinTargetGrams": 75, "fiberTargetGrams": 28},
            thresholds={"maxCaloriesPerServing": 700, "maxSugarGrams": 25, "maxSodiumMg": 650, "maxSaturatedFatGrams": 12},
        )
        self.assertGreater(healthy_h, unhealthy_h + 20)

    def test_truncated_recipes_wrapper_recovery(self):
        from backend.gemini_client import _parse_json_object

        truncated = (
            '{"recipes":['
            '{"title":"Lemon Herb Salmon","prepMinutes":20,"instructions":["Bake salmon."],"nutrition":{"calories":420}},'
            '{"title":"Quinoa Bowl","prepMinutes":15,"instructions":["Mix greens."],"nutrition":{"calories":360}},'
            '{"title":"Incomplete Cut Off","prepMinutes":'
        )
        parsed = _parse_json_object(truncated)
        self.assertIsInstance(parsed.get("recipes"), list)
        self.assertEqual(len(parsed["recipes"]), 2)
        self.assertEqual(parsed["recipes"][0]["title"], "Lemon Herb Salmon")
        self.assertEqual(parsed["recipes"][1]["title"], "Quinoa Bowl")

    def test_multi_item_detected_items_normalization_and_totals(self):
        from backend.services.food_intelligence import _normalize_detected_items

        items, totals = _normalize_detected_items(
            [
                {
                    "name": "Grilled Chicken Breast",
                    "category": "protein",
                    "estimatedPortion": "150g",
                    "quantityAmount": 150,
                    "quantityUnit": "g",
                    "suggestedStorageLocation": "Fridge",
                    "calories": 900,  # deliberately wrong, should reconcile to ~248
                    "proteinGrams": 46,
                    "carbsGrams": 0,
                    "fatGrams": 5,
                    "fiberGrams": 0,
                    "sugarGrams": 0,
                    "sodiumMg": 110,
                    "confidence": 94,
                    "visibleCues": "Seared golden surface.",
                },
                {
                    "name": "Steamed Broccoli",
                    "category": "produce",
                    "estimatedPortion": "1 cup (90g)",
                    "quantityAmount": 1,
                    "quantityUnit": "cup",
                    "suggestedStorageLocation": "Crisper Drawer",
                    "calories": 31,
                    "proteinGrams": 2.6,
                    "carbsGrams": 6.0,
                    "fatGrams": 0.3,
                    "fiberGrams": 2.4,
                    "sugarGrams": 1.5,
                    "sodiumMg": 30,
                    "confidence": 92,
                    "visibleCues": "Bright green florets.",
                },
            ],
            fallback_name="Plate",
            fallback_category="prepared",
            fallback_storage="Fridge",
            fallback_qty=1,
            fallback_unit="serving",
            fallback_conf=90,
            is_food=True,
        )
        self.assertEqual(len(items), 2)
        self.assertLess(items[0]["calories"], 300)
        self.assertEqual(totals["calories"], items[0]["calories"] + items[1]["calories"])
        self.assertAlmostEqual(totals["proteinGrams"], 48.6, places=1)


class TestFssaiStandardsAndHealthEvaluation(unittest.TestCase):
    def test_unhealthy_spread_verdict_and_fssai_quid_ingredients(self):
        from backend.services.fssai_standards import evaluate_health_and_fssai

        res = evaluate_health_and_fssai(
            {
                "calories": 539,
                "proteinGrams": 6.3,
                "carbsGrams": 57.5,
                "sugarGrams": 56.3,
                "fatGrams": 30.9,
                "saturatedFatGrams": 10.6,
                "fiberGrams": 3.4,
                "sodiumMg": 43,
            },
            food_name="Nutella Hazelnut Spread",
            category="pantry",
            nova_group=4,
            ingredients_text="Sugar, Palm Oil, Hazelnuts 13%, Skimmed Milk Powder 8.7%, Fat-Reduced Cocoa 7.4%, Emulsifier: Lecithins (Soya), Vanillin",
        )
        health = res["healthEvaluation"]
        self.assertEqual(health["verdict"], "Unhealthy")
        self.assertLess(health["score"], 45)
        neg_names = [f["factor"] for f in health["negativeFactors"]]
        self.assertIn("Excess Sugar", neg_names)
        self.assertIn("Very High Saturated Fat", neg_names)
        self.assertIn("Ultra-Processed (NOVA 4)", neg_names)

        comp = {it["nutrient"]: it for it in res["fssaiComparison"]["items"]}
        self.assertEqual(res["fssaiComparison"]["basisLabel"], "per 100g")
        self.assertEqual(comp["sugarGrams"]["status"], "more")
        self.assertEqual(comp["sugarGrams"]["assessment"], "high_concern")
        self.assertEqual(comp["saturatedFatGrams"]["status"], "more")
        self.assertEqual(comp["sodiumMg"]["status"], "less")
        self.assertEqual(comp["sodiumMg"]["assessment"], "beneficial")

        ings = res["fssaiIngredients"]
        self.assertGreaterEqual(len(ings), 5)
        # Sugar should lead or remain top weighted, and Hazelnuts 13% must be preserved
        hazelnuts = next((x for x in ings if "hazelnut" in x["name"].lower()), None)
        self.assertIsNotNone(hazelnuts)
        self.assertEqual(hazelnuts["avgPercent"], 13.0)
        self.assertTrue(
            all(ings[i]["avgPercent"] >= ings[i + 1]["avgPercent"] for i in range(len(ings) - 1)),
            f"Ingredients not in FSSAI descending order: {ings}",
        )

    def test_healthy_whole_meal_verdict_and_beverage_standards(self):
        from backend.services.fssai_standards import evaluate_health_and_fssai

        healthy_res = evaluate_health_and_fssai(
            {
                "calories": 145,
                "proteinGrams": 18.5,
                "carbsGrams": 9.0,
                "sugarGrams": 2.0,
                "fatGrams": 3.5,
                "saturatedFatGrams": 0.9,
                "fiberGrams": 3.5,
                "sodiumMg": 95,
            },
            food_name="Grilled Chicken & Broccoli Bowl",
            category="protein",
            nova_group=1,
            raw_ingredients=[
                {"name": "Chicken Breast", "avgPercent": 58, "avgGramsPer100g": 58, "role": "Lean protein"},
                {"name": "Broccoli Florets", "avgPercent": 38, "avgGramsPer100g": 38, "role": "Vegetable"},
                {"name": "Olive Oil & Herbs", "avgPercent": 4, "avgGramsPer100g": 4, "role": "Seasoning"},
            ],
        )
        self.assertEqual(healthy_res["healthEvaluation"]["verdict"], "Healthy")
        self.assertGreaterEqual(healthy_res["healthEvaluation"]["score"], 75)
        comp = {it["nutrient"]: it for it in healthy_res["fssaiComparison"]["items"]}
        self.assertEqual(comp["proteinGrams"]["status"], "more")
        self.assertEqual(comp["proteinGrams"]["assessment"], "beneficial")
        self.assertEqual(comp["sugarGrams"]["status"], "less")
        self.assertEqual(comp["sugarGrams"]["assessment"], "beneficial")

        soda_res = evaluate_health_and_fssai(
            {
                "calories": 42,
                "proteinGrams": 0.0,
                "carbsGrams": 10.6,
                "sugarGrams": 10.6,
                "fatGrams": 0.0,
                "saturatedFatGrams": 0.0,
                "fiberGrams": 0.0,
                "sodiumMg": 15,
            },
            food_name="Cola Soft Drink",
            category="beverage",
            nova_group=4,
        )
        self.assertEqual(soda_res["fssaiComparison"]["basisLabel"], "per 100ml")
        soda_comp = {it["nutrient"]: it for it in soda_res["fssaiComparison"]["items"]}
        self.assertEqual(soda_comp["sugarGrams"]["status"], "more")
        self.assertEqual(soda_res["healthEvaluation"]["verdict"], "Unhealthy")

    def test_classify_food_recovers_missing_macros_and_items(self):
        from unittest.mock import patch
        from backend.services.food_intelligence import classify_food

        calls = [
            {
                "isFoodDetected": True,
                "detectedName": "Boiled Eggs with Steamed Broccoli and Toast",
                "detectedCategory": "prepared",
                "alternativeCandidates": ["Breakfast plate"],
                "classificationConfidence": 92,
                "suggestedStorageLocation": "Fridge",
                "suggestedQuantityAmount": "1",
                "suggestedQuantityUnit": "serving",
                "clarifyingQuestions": [],
                "visibleConditionSummary": "User description",
                "abnormalities": [],
                "hasConcerningVisualCues": False,
                "estimatedIngredients": [
                    {"name": "Broccoli", "avgPercent": 40, "avgGramsPer100g": 40, "role": "vegetable"},
                    {"name": "Egg", "avgPercent": 35, "avgGramsPer100g": 35, "role": "protein"},
                    {"name": "Whole Wheat Toast", "avgPercent": 25, "avgGramsPer100g": 25, "role": "grain"},
                ],
                # Simulate initial LLM skipping detectedItems & nutrientsPer100g
            },
            {
                "detectedItems": [
                    {
                        "name": "Boiled Eggs",
                        "category": "protein",
                        "estimatedPortion": "2 large (100g)",
                        "quantityAmount": 2,
                        "quantityUnit": "egg",
                        "suggestedStorageLocation": "Fridge",
                        "calories": 155,
                        "proteinGrams": 12.6,
                        "carbsGrams": 1.1,
                        "fatGrams": 10.6,
                        "fiberGrams": 0.0,
                        "sugarGrams": 1.1,
                        "sodiumMg": 124,
                        "confidence": 94,
                        "visibleCues": "Described boiled eggs",
                    },
                    {
                        "name": "Steamed Broccoli",
                        "category": "produce",
                        "estimatedPortion": "1 cup (91g)",
                        "quantityAmount": 1,
                        "quantityUnit": "cup",
                        "suggestedStorageLocation": "Fridge",
                        "calories": 31,
                        "proteinGrams": 2.5,
                        "carbsGrams": 6.0,
                        "fatGrams": 0.3,
                        "fiberGrams": 2.4,
                        "sugarGrams": 1.5,
                        "sodiumMg": 30,
                        "confidence": 94,
                        "visibleCues": "Described steamed broccoli",
                    },
                ],
                "nutrientsPer100g": {
                    "calories": 135,
                    "proteinGrams": 10.2,
                    "carbsGrams": 8.4,
                    "fatGrams": 6.1,
                    "saturatedFatGrams": 1.8,
                    "fiberGrams": 2.3,
                    "sugarGrams": 1.5,
                    "sodiumMg": 140,
                },
            },
        ]

        with patch(
            "backend.services.food_intelligence.generate_json_with_retry",
            side_effect=calls,
        ) as mocked_call:
            out = classify_food(hint="2 boiled eggs, 1 cup steamed broccoli")

        self.assertEqual(mocked_call.call_count, 2)
        self.assertEqual(len(out["detectedItems"]), 2)
        self.assertGreater(out["mealTotals"]["calories"], 150)
        self.assertEqual(out["nutrientsPer100g"]["calories"], 135)
        self.assertEqual(out["healthEvaluation"]["verdict"], "Healthy")


class TestVisionFallbackAndErrorHandling(unittest.TestCase):
    def test_content_must_be_string_triggers_vision_fallback_without_blocking_text(self):
        import os
        from unittest.mock import patch
        from backend import gemini_client

        gemini_client._clear_model_state_caches()

        self.assertTrue(
            gemini_client._is_vision_unsupported_error(400, "messages[1].content must be a string")
        )
        self.assertTrue(
            gemini_client._is_model_unavailable_error(400, "'messages[1].content' : value must be a string")
        )

        # Ensure multimodal Qwen 3.8 27B is prioritized while known text-only models are excluded
        default_img_candidates = gemini_client._build_model_candidates(True, "llama-3.3-70b-versatile")
        self.assertIn("qwen/qwen3.8-27b", default_img_candidates)
        self.assertNotIn("llama-3.3-70b-versatile", default_img_candidates)

        with patch.dict(os.environ, {"AI_VISION_MODEL": "qwen/qwen3-32b"}, clear=False):
            img_candidates = gemini_client._build_model_candidates(True, "llama-3.3-70b-versatile")
        self.assertNotIn("qwen/qwen3-32b", img_candidates)
        self.assertNotIn("llama-3.3-70b-versatile", img_candidates)
        self.assertIn("qwen/qwen3.8-27b", img_candidates)

        # Simulate first vision candidate returning 400 "messages[1].content must be a string"
        # and explicit fallback vision model succeeding
        seen_models: list[str] = []

        def fake_request(*, model, **_kwargs):
            seen_models.append(model)
            if model == "qwen/qwen3.8-27b":
                raise gemini_client._to_friendly_error(
                    400, "INVALID_REQUEST_ERROR", "messages[1].content must be a string"
                )
            return '{"ok":true,"food":"apple"}'

        with patch.dict(
            os.environ,
            {
                "GROQ_API_KEY": "gsk_test_dummy_key_12345",
                "AI_VISION_FALLBACK_MODEL": "custom-vision-fallback",
            },
            clear=False,
        ):
            with patch.object(
                gemini_client, "_single_chat_completion_request", side_effect=fake_request
            ):
                res = gemini_client.generate_json_with_retry(
                    parts=[
                        {"text": "Identify this food"},
                        {"inlineData": {"mimeType": "image/jpeg", "data": "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo="}},
                    ],
                    response_schema={"type": "OBJECT", "properties": {"ok": {"type": "BOOLEAN"}}},
                )

        self.assertEqual(res, {"ok": True, "food": "apple"})
        self.assertIn("qwen/qwen3.8-27b", seen_models)
        self.assertIn("custom-vision-fallback", seen_models)
        # Recorded in _NO_VISION_MODELS, NOT _UNAVAILABLE_MODELS
        self.assertTrue(gemini_client._is_model_no_vision("qwen/qwen3.8-27b"))
        self.assertFalse(gemini_client._is_model_marked_unavailable("qwen/qwen3.8-27b"))
        # Excluded on subsequent image calls, but still usable if explicitly passed for text
        self.assertNotIn("qwen/qwen3.8-27b", gemini_client._build_model_candidates(True, ""))
        self.assertIn(
            "qwen/qwen3.8-27b",
            gemini_client._build_model_candidates(False, "qwen/qwen3.8-27b"),
        )
        gemini_client._clear_model_state_caches()


class TestKitchenIntelligence(unittest.TestCase):
    def test_word_boundary_matching_and_ingredient_formatting(self):
        from backend.services.recipe_intelligence import (
            _format_ingredient_line,
            _ingredient_matches_name,
        )

        self.assertFalse(_ingredient_matches_name("Boiled egg", "oil"))
        self.assertFalse(_ingredient_matches_name("Grilled steak", "tea"))
        self.assertTrue(_ingredient_matches_name("Brown Rice", "rice"))
        self.assertTrue(_ingredient_matches_name("2 large eggs", "Eggs"))

        self.assertEqual(_format_ingredient_line("2 large eggs", "Eggs"), "2 large eggs")
        self.assertEqual(_format_ingredient_line("2 eggs", "Boiled Eggs"), "Boiled Eggs (2 eggs)")
        self.assertEqual(_format_ingredient_line("1 medium tomato", "Tomatoes"), "Tomatoes (1 medium tomato)")
        self.assertEqual(_format_ingredient_line("2 tbsp", "Olive Oil"), "2 tbsp Olive Oil")
        self.assertEqual(_format_ingredient_line("", "Fresh Spinach"), "Fresh Spinach")

    def test_recommend_recipes_extra_ingredients_meal_type_and_empty_inventory(self):
        from unittest.mock import patch
        from backend.services.recipe_intelligence import recommend_recipes

        captured_prompts: list[str] = []

        def fake_llm(*, parts, **_kwargs):
            captured_prompts.append(parts[0]["text"])
            return {
                "recipes": [
                    {
                        "title": "Tomato Paneer Scramble",
                        "prepMinutes": 15,
                        "servings": 2,
                        "healthMatchScore": 84,
                        "tasteMatchScore": 82,
                        "wasteAwareNote": "Uses your extra paneer and tomatoes.",
                        "ingredients": [
                            {
                                "name": "Paneer",
                                "quantity": "150g Paneer",
                                "availableInInventory": False,
                            },
                            {
                                "name": "Tomatoes",
                                "quantity": "2 medium",
                                "availableInInventory": False,
                            },
                            {
                                "name": "Boiled egg",
                                "quantity": "1 boiled egg",
                                "availableInInventory": True,
                            },
                            {
                                "name": "Olive oil",
                                "quantity": "1 tbsp",
                                "availableInInventory": False,
                            },
                        ],
                        "instructions": ["Crumble paneer.", "Saute with tomatoes and spices."],
                        "nutrition": {
                            "calories": 360,
                            "proteinGrams": 22,
                            "carbsGrams": 10,
                            "sugarGrams": 4,
                            "fatGrams": 24,
                            "saturatedFatGrams": 9,
                            "fiberGrams": 3,
                            "sodiumMg": 320,
                            "highlights": ["High protein breakfast"],
                            "uncertaintyNote": "Estimate based on standard paneer.",
                        },
                    }
                ]
            }

        # Empty saved inventory + extra on-hand ingredients + meal_type="breakfast"
        with patch("backend.services.recipe_intelligence.generate_json_with_retry", side_effect=fake_llm):
            out = recommend_recipes(
                inventory=[],
                health_priority=75,
                taste_priority=75,
                cook_with_what_i_have=True,
                profile={"enabled": True, "dietaryPreferences": ["Vegetarian"]},
                count=2,
                extra_ingredients=["paneer", "tomatoes", "oil"],
                meal_type="breakfast",
            )

        self.assertEqual(len(out["recipes"]), 1)
        recipe = out["recipes"][0]
        self.assertIn("Meal Style Focus: Breakfast dishes", captured_prompts[0])
        # Word boundary ensures "oil" matches "Olive oil", NOT "Boiled egg", and "150g Paneer" is not duplicated
        self.assertIn("150g Paneer", recipe["availableIngredients"])
        self.assertIn("2 medium Tomatoes", recipe["availableIngredients"])
        self.assertIn("1 tbsp Olive oil", recipe["availableIngredients"])
        self.assertEqual(recipe["missingIngredients"], ["1 boiled egg"])
        for k in ("calories", "proteinGrams", "carbsGrams", "sugarGrams", "fatGrams", "saturatedFatGrams", "fiberGrams", "sodiumMg"):
            self.assertIsInstance(recipe[k], int)

        # Completely empty pantry & no extras: calibrate_recipe_scores uses neutral pool (doesn't tank tasteMatchScore)
        with patch("backend.services.recipe_intelligence.generate_json_with_retry", side_effect=fake_llm):
            empty_out = recommend_recipes(
                inventory=[],
                health_priority=75,
                taste_priority=75,
                cook_with_what_i_have=True,
                profile={"enabled": False},
                count=1,
            )
        self.assertEqual(len(empty_out["recipes"]), 1)
        self.assertGreaterEqual(empty_out["recipes"][0]["tasteMatchScore"], 75)


class TestAgeFactorNutritionSuitability(unittest.TestCase):
    def test_parse_optional_user_age_enforces_privacy_policy_minimum_10(self):
        from backend.services.fssai_standards import (
            age_bracket_short_label,
            parse_optional_user_age,
        )

        self.assertIsNone(parse_optional_user_age(None))
        self.assertIsNone(parse_optional_user_age(""))
        self.assertEqual(parse_optional_user_age(10), 10)
        self.assertEqual(parse_optional_user_age("14"), 14)
        self.assertEqual(parse_optional_user_age(72), 72)

        self.assertEqual(age_bracket_short_label(14), "Youth 10–17")
        self.assertEqual(age_bracket_short_label(30), "Adult 18–64")
        self.assertEqual(age_bracket_short_label(72), "Senior 65+")

        for bad_age in (9, 0, -5, 121, 14.5, "abc", True):
            with self.assertRaises(ValueError):
                parse_optional_user_age(bad_age)

    def test_evaluate_health_and_fssai_adjusts_verdict_and_factors_by_age(self):
        from backend.services.fssai_standards import evaluate_health_and_fssai

        # Borderline savory snack with high sodium (720mg) & elevated saturated fat (6.2g)
        savory_nutrients = {
            "calories": 245,
            "proteinGrams": 7.0,
            "carbsGrams": 24.0,
            "sugarGrams": 3.0,
            "fatGrams": 13.0,
            "saturatedFatGrams": 6.2,
            "fiberGrams": 2.5,
            "sodiumMg": 720,
        }
        adult_res = evaluate_health_and_fssai(
            savory_nutrients,
            food_name="Spiced Savory Snack",
            category="prepared",
            nova_group=3,
            user_age=30,
        )
        senior_res = evaluate_health_and_fssai(
            savory_nutrients,
            food_name="Spiced Savory Snack",
            category="prepared",
            nova_group=3,
            user_age=72,
        )
        youth_res = evaluate_health_and_fssai(
            savory_nutrients,
            food_name="Spiced Savory Snack",
            category="prepared",
            nova_group=3,
            user_age=14,
        )

        self.assertIn("For age 72 (Senior 65+):", senior_res["healthEvaluation"]["summary"])
        self.assertIn("For age 14 (Youth 10–17):", youth_res["healthEvaluation"]["summary"])
        self.assertLess(
            senior_res["healthEvaluation"]["score"],
            adult_res["healthEvaluation"]["score"],
        )
        self.assertTrue(
            any("Age Factor (Age 72 · Senior 65+)" == f["factor"] for f in senior_res["healthEvaluation"]["negativeFactors"])
        )
        self.assertTrue(
            any("Age Factor (Age 14 · Youth 10–17)" == f["factor"] for f in youth_res["healthEvaluation"]["negativeFactors"])
        )

    def test_dietary_compatibility_adds_senior_sodium_and_youth_caffeine_warnings(self):
        senior_check = evaluate_recipe_compatibility(
            title="Soy Glazed Noodle Bowl",
            ingredients=[{"name": "Udon noodles", "quantity": "150g"}],
            nutrition={"calories": 410, "carbsGrams": 58, "sugarGrams": 8, "sodiumMg": 680, "saturatedFatGrams": 3},
            profile={"enabled": False, "age": 70},
        )
        labels_senior = [w["label"] for w in senior_check["warnings"]]
        self.assertIn("Senior sodium watch (Age 70)", labels_senior)

        youth_check = evaluate_recipe_compatibility(
            title="Iced Espresso Mocha Shake",
            ingredients=[{"name": "Espresso shot", "quantity": "60ml"}],
            nutrition={"calories": 280, "carbsGrams": 38, "sugarGrams": 26, "sodiumMg": 120, "saturatedFatGrams": 5},
            profile={"enabled": True, "age": 14},
        )
        labels_youth = [w["label"] for w in youth_check["warnings"]]
        self.assertIn("Youth caffeine note (Age 14)", labels_youth)
        self.assertIn("Youth nutrition balance (Age 14)", labels_youth)


if __name__ == "__main__":
    unittest.main()
