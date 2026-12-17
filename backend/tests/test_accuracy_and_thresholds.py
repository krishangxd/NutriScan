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


if __name__ == "__main__":
    unittest.main()
