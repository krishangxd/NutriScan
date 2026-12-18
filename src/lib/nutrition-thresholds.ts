export interface NutritionThresholds {
  maxCaloriesPerServing: number;
  maxSugarGrams: number;
  maxCarbsGrams: number;
  maxSodiumMg: number;
  maxSaturatedFatGrams: number;
  minConfidenceThreshold: number;
  minRecipeMatchScore: number;
}

export const THRESHOLD_BOUNDS = {
  maxCaloriesPerServing: { min: 150, max: 2500, default: 700 },
  maxSugarGrams: { min: 2, max: 150, default: 25 },
  maxCarbsGrams: { min: 10, max: 300, default: 75 },
  maxSodiumMg: { min: 100, max: 3000, default: 650 },
  maxSaturatedFatGrams: { min: 1, max: 100, default: 12 },
  minConfidenceThreshold: { min: 30, max: 90, default: 60 },
  minRecipeMatchScore: { min: 20, max: 95, default: 60 },
} as const;

export const DEFAULT_NUTRITION_THRESHOLDS: NutritionThresholds = {
  maxCaloriesPerServing: THRESHOLD_BOUNDS.maxCaloriesPerServing.default,
  maxSugarGrams: THRESHOLD_BOUNDS.maxSugarGrams.default,
  maxCarbsGrams: THRESHOLD_BOUNDS.maxCarbsGrams.default,
  maxSodiumMg: THRESHOLD_BOUNDS.maxSodiumMg.default,
  maxSaturatedFatGrams: THRESHOLD_BOUNDS.maxSaturatedFatGrams.default,
  minConfidenceThreshold: THRESHOLD_BOUNDS.minConfidenceThreshold.default,
  minRecipeMatchScore: THRESHOLD_BOUNDS.minRecipeMatchScore.default,
};

function clampBound(
  raw: unknown,
  bounds: { min: number; max: number; default: number }
): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return bounds.default;
  return Math.min(bounds.max, Math.max(bounds.min, n));
}

export function normalizeThresholds(
  input?: Partial<NutritionThresholds> | null
): NutritionThresholds {
  return {
    maxCaloriesPerServing: clampBound(
      input?.maxCaloriesPerServing,
      THRESHOLD_BOUNDS.maxCaloriesPerServing
    ),
    maxSugarGrams: clampBound(
      input?.maxSugarGrams,
      THRESHOLD_BOUNDS.maxSugarGrams
    ),
    maxCarbsGrams: clampBound(
      input?.maxCarbsGrams,
      THRESHOLD_BOUNDS.maxCarbsGrams
    ),
    maxSodiumMg: clampBound(input?.maxSodiumMg, THRESHOLD_BOUNDS.maxSodiumMg),
    maxSaturatedFatGrams: clampBound(
      input?.maxSaturatedFatGrams,
      THRESHOLD_BOUNDS.maxSaturatedFatGrams
    ),
    minConfidenceThreshold: clampBound(
      input?.minConfidenceThreshold,
      THRESHOLD_BOUNDS.minConfidenceThreshold
    ),
    minRecipeMatchScore: clampBound(
      input?.minRecipeMatchScore,
      THRESHOLD_BOUNDS.minRecipeMatchScore
    ),
  };
}

export function validateThresholdsInput(
  input: Partial<NutritionThresholds>
): string | null {
  const checks: Array<[keyof NutritionThresholds, string]> = [
    ['maxCaloriesPerServing', 'Max calories per serving'],
    ['maxSugarGrams', 'Max sugar'],
    ['maxCarbsGrams', 'Max carbs'],
    ['maxSodiumMg', 'Max sodium'],
    ['maxSaturatedFatGrams', 'Max saturated fat'],
    ['minConfidenceThreshold', 'Minimum scan confidence threshold'],
    ['minRecipeMatchScore', 'Minimum recipe match threshold'],
  ];

  for (const [key, label] of checks) {
    const val = input[key];
    if (val === undefined) continue;
    const bounds = THRESHOLD_BOUNDS[key];
    if (!Number.isFinite(val) || val < bounds.min || val > bounds.max) {
      return `${label} must be between ${bounds.min} and ${bounds.max}.`;
    }
  }
  return null;
}

export interface ThresholdCheckAlert {
  metric:
    | 'calories'
    | 'sugarGrams'
    | 'carbsGrams'
    | 'sodiumMg'
    | 'saturatedFatGrams';
  label: string;
  actual: number;
  limit: number;
  unit: string;
  status: 'near' | 'exceeded';
  detail: string;
}

export interface NutrientSnapshot {
  calories?: number | null;
  proteinGrams?: number | null;
  carbsGrams?: number | null;
  fatGrams?: number | null;
  sugarGrams?: number | null;
  sodiumMg?: number | null;
  saturatedFatGrams?: number | null;
}

export function evaluateNutrientThresholds(
  nutrients: NutrientSnapshot | null | undefined,
  thresholdsInput?: Partial<NutritionThresholds> | null
): ThresholdCheckAlert[] {
  if (!nutrients) return [];
  const thresholds = normalizeThresholds(thresholdsInput);
  const alerts: ThresholdCheckAlert[] = [];

  const specs: Array<{
    metric: ThresholdCheckAlert['metric'];
    label: string;
    actual: number | null | undefined;
    limit: number;
    unit: string;
  }> = [
    {
      metric: 'calories',
      label: 'Calories',
      actual: nutrients.calories,
      limit: thresholds.maxCaloriesPerServing,
      unit: 'kcal',
    },
    {
      metric: 'sugarGrams',
      label: 'Sugar',
      actual: nutrients.sugarGrams,
      limit: thresholds.maxSugarGrams,
      unit: 'g',
    },
    {
      metric: 'carbsGrams',
      label: 'Carbs',
      actual: nutrients.carbsGrams,
      limit: thresholds.maxCarbsGrams,
      unit: 'g',
    },
    {
      metric: 'sodiumMg',
      label: 'Sodium',
      actual: nutrients.sodiumMg,
      limit: thresholds.maxSodiumMg,
      unit: 'mg',
    },
    {
      metric: 'saturatedFatGrams',
      label: 'Sat. Fat',
      actual: nutrients.saturatedFatGrams,
      limit: thresholds.maxSaturatedFatGrams,
      unit: 'g',
    },
  ];

  for (const s of specs) {
    if (s.actual === null || s.actual === undefined) continue;
    const val = Number(s.actual);
    if (!Number.isFinite(val) || val <= 0) continue;

    if (val > s.limit) {
      alerts.push({
        metric: s.metric,
        label: s.label,
        actual: Math.round(val * 10) / 10,
        limit: s.limit,
        unit: s.unit,
        status: 'exceeded',
        detail: `${s.label} (${Math.round(val * 10) / 10}${s.unit}) exceeds your ${s.limit}${s.unit} threshold.`,
      });
    } else if (val >= s.limit * 0.85) {
      alerts.push({
        metric: s.metric,
        label: s.label,
        actual: Math.round(val * 10) / 10,
        limit: s.limit,
        unit: s.unit,
        status: 'near',
        detail: `${s.label} (${Math.round(val * 10) / 10}${s.unit}) is near your ${s.limit}${s.unit} threshold.`,
      });
    }
  }

  return alerts;
}

export function computeWeightedRecipeMatch(
  healthMatchScore: number,
  tasteMatchScore: number,
  healthPriority: number,
  tastePriority: number
): number {
  const hWeight = Math.max(0, Number(healthPriority) || 0);
  const tWeight = Math.max(0, Number(tastePriority) || 0);
  const total = hWeight + tWeight;
  if (total <= 0) {
    return Math.round((healthMatchScore + tasteMatchScore) / 2);
  }
  return Math.round(
    (healthMatchScore * hWeight + tasteMatchScore * tWeight) / total
  );
}

export interface KitchenFilterCriteria {
  minMatchScore: number;
  maxPrepMinutes: number | null;
  enforceNutritionCaps: boolean;
  thresholds: NutritionThresholds;
  healthPriority: number;
  tastePriority: number;
}

export interface RecipeThresholdCandidate {
  healthMatchScore: number;
  tasteMatchScore: number;
  prepMinutes: number;
  calories: number;
  carbsGrams: number;
  sugarGrams?: number;
  sodiumMg?: number;
  saturatedFatGrams?: number;
  compatibilityStatus: string;
}

export function passesKitchenThresholds(
  recipe: RecipeThresholdCandidate,
  criteria: KitchenFilterCriteria
): boolean {
  if (recipe.compatibilityStatus === 'blocked') {
    return false;
  }
  const match = computeWeightedRecipeMatch(
    recipe.healthMatchScore,
    recipe.tasteMatchScore,
    criteria.healthPriority,
    criteria.tastePriority
  );
  if (match < criteria.minMatchScore) {
    return false;
  }
  if (
    criteria.maxPrepMinutes !== null &&
    criteria.maxPrepMinutes > 0 &&
    recipe.prepMinutes > criteria.maxPrepMinutes
  ) {
    return false;
  }
  if (criteria.enforceNutritionCaps) {
    const exceeded = evaluateNutrientThresholds(
      {
        calories: recipe.calories,
        carbsGrams: recipe.carbsGrams,
        sugarGrams: recipe.sugarGrams,
        sodiumMg: recipe.sodiumMg,
        saturatedFatGrams: recipe.saturatedFatGrams,
      },
      criteria.thresholds
    ).some((a) => a.status === 'exceeded');
    if (exceeded) return false;
  }
  return true;
}

export function computeMacroCalories(
  proteinGrams: number,
  carbsGrams: number,
  fatGrams: number
): number {
  const p = Math.max(0, Number(proteinGrams) || 0);
  const c = Math.max(0, Number(carbsGrams) || 0);
  const f = Math.max(0, Number(fatGrams) || 0);
  return Math.round(p * 4 + c * 4 + f * 9);
}

export const MIN_USER_AGE = 10;
export const MAX_USER_AGE = 120;

export interface AgeNutritionBracket {
  id: 'youth' | 'adult' | 'senior';
  label: string;
  summary: string;
}

export function validateAgeInput(raw: unknown): {
  age: number | undefined;
  error: string | null;
} {
  if (raw === undefined || raw === null) {
    return { age: undefined, error: null };
  }
  const str = String(raw).trim();
  if (!str) {
    return { age: undefined, error: null };
  }
  const num = Number(str);
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    return {
      age: undefined,
      error: 'Age must be a whole number in years.',
    };
  }
  if (num < MIN_USER_AGE) {
    return {
      age: undefined,
      error: `Minimum age is ${MIN_USER_AGE} years as stated in the NutriScan Privacy Policy.`,
    };
  }
  if (num > MAX_USER_AGE) {
    return {
      age: undefined,
      error: `Age must be ${MAX_USER_AGE} years or under.`,
    };
  }
  return { age: num, error: null };
}

export function getAgeNutritionBracket(age: number): AgeNutritionBracket {
  if (age <= 17) {
    return {
      id: 'youth',
      label: 'Youth (10–17)',
      summary:
        'Prioritizes protein and whole foods for growth while applying stricter penalties on added sugar, ultra-processed snacks, and high-sodium items.',
    };
  }
  if (age >= 65) {
    return {
      id: 'senior',
      label: 'Senior (65+)',
      summary:
        'Emphasizes adequate protein, fiber, and heart-health limits with tighter sodium and saturated fat checks.',
    };
  }
  return {
    id: 'adult',
    label: 'Adult (18–64)',
    summary:
      'Applies balanced adult FSSAI per-100g benchmarks for sugar, saturated fat, sodium, fiber, and protein.',
  };
}

