import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_NUTRITION_THRESHOLDS,
  computeMacroCalories,
  computeWeightedRecipeMatch,
  evaluateNutrientThresholds,
  normalizeThresholds,
  passesKitchenThresholds,
  validateThresholdsInput,
} from './nutrition-thresholds';

describe('normalizeThresholds', () => {
  it('returns defaults when input is null or undefined', () => {
    assert.deepEqual(normalizeThresholds(null), DEFAULT_NUTRITION_THRESHOLDS);
    assert.deepEqual(normalizeThresholds(undefined), DEFAULT_NUTRITION_THRESHOLDS);
  });

  it('clamps out-of-range threshold values into safe bounds', () => {
    const clamped = normalizeThresholds({
      maxCaloriesPerServing: 20,
      maxSugarGrams: 500,
      maxCarbsGrams: -10,
      maxSodiumMg: 99999,
      maxSaturatedFatGrams: 0,
      minConfidenceThreshold: 12,
      minRecipeMatchScore: 99,
    });
    assert.equal(clamped.maxCaloriesPerServing, 150);
    assert.equal(clamped.maxSugarGrams, 150);
    assert.equal(clamped.maxCarbsGrams, 10);
    assert.equal(clamped.maxSodiumMg, 3000);
    assert.equal(clamped.maxSaturatedFatGrams, 1);
    assert.equal(clamped.minConfidenceThreshold, 30);
    assert.equal(clamped.minRecipeMatchScore, 95);
  });
});

describe('validateThresholdsInput', () => {
  it('returns null for valid thresholds and an error string when out of bounds', () => {
    assert.equal(validateThresholdsInput(DEFAULT_NUTRITION_THRESHOLDS), null);
    assert.match(
      validateThresholdsInput({ maxSugarGrams: 1 }) || '',
      /Max sugar must be between 2 and 150/
    );
    assert.match(
      validateThresholdsInput({ minRecipeMatchScore: 99 }) || '',
      /Minimum recipe match threshold must be between 20 and 95/
    );
  });
});

describe('evaluateNutrientThresholds', () => {
  it('detects both near (>=85%) and exceeded (>100%) thresholds accurately', () => {
    const alerts = evaluateNutrientThresholds(
      {
        calories: 620, // near 700 (88.5%)
        sugarGrams: 30, // exceeded > 25
        carbsGrams: 40, // safe
        sodiumMg: 600, // near 650 (92.3%)
        saturatedFatGrams: 15, // exceeded > 12
      },
      DEFAULT_NUTRITION_THRESHOLDS
    );

    const byMetric = new Map(alerts.map((a) => [a.metric, a]));
    assert.equal(byMetric.get('calories')?.status, 'near');
    assert.equal(byMetric.get('sugarGrams')?.status, 'exceeded');
    assert.equal(byMetric.has('carbsGrams'), false);
    assert.equal(byMetric.get('sodiumMg')?.status, 'near');
    assert.equal(byMetric.get('saturatedFatGrams')?.status, 'exceeded');
  });

  it('ignores missing or zero values', () => {
    const alerts = evaluateNutrientThresholds(
      { calories: 0, sugarGrams: undefined, sodiumMg: null },
      DEFAULT_NUTRITION_THRESHOLDS
    );
    assert.equal(alerts.length, 0);
  });
});

describe('computeWeightedRecipeMatch & passesKitchenThresholds', () => {
  it('computes weighted score accurately and handles 0/0 fallback', () => {
    assert.equal(computeWeightedRecipeMatch(90, 70, 75, 25), 85);
    assert.equal(computeWeightedRecipeMatch(80, 60, 0, 0), 70);
  });

  it('filters recipes by blocked status, minMatchScore, maxPrepMinutes, and nutrition caps', () => {
    const baseRecipe = {
      healthMatchScore: 86,
      tasteMatchScore: 78,
      prepMinutes: 25,
      calories: 520,
      carbsGrams: 45,
      sugarGrams: 12,
      sodiumMg: 480,
      saturatedFatGrams: 6,
      compatibilityStatus: 'compatible',
    };

    const criteria = {
      minMatchScore: 80,
      maxPrepMinutes: 30,
      enforceNutritionCaps: true,
      thresholds: DEFAULT_NUTRITION_THRESHOLDS,
      healthPriority: 75,
      tastePriority: 25,
    };

    assert.equal(passesKitchenThresholds(baseRecipe, criteria), true);

    assert.equal(
      passesKitchenThresholds({ ...baseRecipe, compatibilityStatus: 'blocked' }, criteria),
      false
    );
    assert.equal(
      passesKitchenThresholds({ ...baseRecipe, prepMinutes: 40 }, criteria),
      false
    );
    assert.equal(
      passesKitchenThresholds({ ...baseRecipe, sugarGrams: 32 }, criteria),
      false
    );
    assert.equal(
      passesKitchenThresholds(
        { ...baseRecipe, sugarGrams: 32 },
        { ...criteria, enforceNutritionCaps: false }
      ),
      true
    );
    assert.equal(
      passesKitchenThresholds(
        { ...baseRecipe, healthMatchScore: 60, tasteMatchScore: 65 },
        criteria
      ),
      false
    );
  });
});

describe('computeMacroCalories', () => {
  it('calculates 4-4-9 Atwater calories consistently', () => {
    assert.equal(computeMacroCalories(25, 40, 12), 25 * 4 + 40 * 4 + 12 * 9);
  });
});
