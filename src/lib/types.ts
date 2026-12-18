export type FoodCategory =
  | 'produce'
  | 'dairy'
  | 'bakery'
  | 'protein'
  | 'pantry'
  | 'prepared'
  | 'beverage'
  | 'other';

export type ConsumptionStatus = 'active' | 'consumed' | 'discarded';

export type SuitabilityStatus =
  | 'suitable_for_use'
  | 'inspect_carefully'
  | 'do_not_recommend'
  | 'unassessed';

export type AssessedSuitabilityStatus =
  | 'suitable_for_use'
  | 'inspect_carefully'
  | 'do_not_recommend';

export type UncertaintyLevel = 'Low' | 'Moderate' | 'High' | 'Unassessed';
export type AssessedUncertaintyLevel = 'Low' | 'Moderate' | 'High';

export type CompatibilityStatus = 'compatible' | 'caution' | 'blocked';

export interface ScanUserContext {
  purchaseDate?: string;
  openingDate?: string;
  storageLocation?: string;
  storageConditions?: string;
}

export interface ModelCapabilities {
  canDetermine: string[];
  cannotDetermine: string[];
}

export interface RecipeIngredientItem {
  name: string;
  quantity: string;
  availableInInventory: boolean;
  inventoryItemId?: string | null;
  suitabilityNote?: string;
  substitutions?: string[];
}

export interface RecipeNutritionInfo {
  calories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  fiberGrams: number;
  sodiumMg?: number;
  highlights: string[];
  uncertaintyNote: string;
}

export interface CompatibilityWarning {
  severity: 'block' | 'warning' | 'info';
  category:
    | 'allergen'
    | 'intolerance'
    | 'preference'
    | 'cross_contact'
    | 'restriction'
    | 'medical_condition';
  label: string;
  detail: string;
}

export type MedicalVerdict =
  | 'Generally compatible'
  | 'Eat with caution'
  | 'Generally avoid';

export interface MedicalConditionGuidance {
  condition: string;
  verdict: MedicalVerdict;
  reason: string;
}

export interface FoodNutrientEstimate {
  servingBasis: string;
  calories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  fiberGrams: number;
  sugarGrams: number;
  sodiumMg: number;
  vitaminsAndMinerals: string[];
}

export type HealthVerdict = 'Healthy' | 'Moderately Healthy' | 'Unhealthy';

export interface HealthFactorItem {
  polarity: '+' | '-';
  factor: string;
  detail: string;
}

export interface HealthEvaluation {
  verdict: HealthVerdict;
  score: number;
  summary: string;
  positiveFactors: HealthFactorItem[];
  negativeFactors: HealthFactorItem[];
}

export type FssaiNutrientStatus = 'more' | 'less' | 'within';

export type FssaiNutrientAssessment =
  | 'beneficial'
  | 'optimal'
  | 'neutral'
  | 'caution'
  | 'high_concern'
  | 'low_concern';

export interface FssaiNutrientComparisonItem {
  nutrient: string;
  label: string;
  actual: number;
  unit: string;
  standardLabel: string;
  standardMin: number;
  standardMax: number;
  status: FssaiNutrientStatus;
  assessment: FssaiNutrientAssessment;
  deltaText: string;
}

export interface FssaiComparison {
  basisLabel: string;
  items: FssaiNutrientComparisonItem[];
  moreCount: number;
  lessCount: number;
  concernExcessCount: number;
  concernDeficientCount: number;
}

export interface FssaiIngredientEstimate {
  name: string;
  avgPercent: number;
  avgGramsPer100g: number;
  sourceNote?: string;
  role?: string;
}

// 1. User Account Document (/users/{userId})
export interface NutriUserAccount {
  uid: string;
  displayName: string;
  onboardingCompleted: boolean;
  metricUnits: boolean;
  freshnessReminders: boolean;
  keepPhotosLocal: boolean;
  themePreference: 'light' | 'dark';
  createdAt: string;
  updatedAt: string;
}

// 2. Private PII Document (/users/{userId}/private/account)
export interface NutriUserPrivateInfo {
  uid: string;
  email: string;
  photoUrl: string;
  createdAt: string;
  updatedAt: string;
}

// 3. Personal Food Inventory (/users/{userId}/foodItems/{itemId})
export interface NutriFoodItem {
  id: string;
  ownerId: string;
  name: string;
  category: FoodCategory;
  quantityAmount: number;
  quantityUnit: string;
  purchaseDate: string;
  openingDate: string;
  storageLocation: string;
  storageConditions: string;
  consumptionStatus: ConsumptionStatus;
  latestSuitability: SuitabilityStatus;
  latestConditionSummary: string;
  latestFreshnessWindow: string;
  latestConfidence: number;
  latestUncertaintyLevel: UncertaintyLevel;
  photoId: string;
  scanCount: number;
  createdAt: string;
  updatedAt: string;
}

// 4. Immutable Scan Assessment (/users/{userId}/foodItems/{itemId}/scans/{scanId})
export interface NutriScanAssessment {
  id: string;
  ownerId: string;
  foodItemId: string;
  capturedSource: 'camera' | 'gallery';
  photoId: string;
  detectedName: string;
  detectedCategory: string;
  visibleCondition: string;
  abnormalities: string[];
  estimatedFreshness: string;
  suitabilityStatus: AssessedSuitabilityStatus;
  confidenceScore: number;
  uncertaintyLevel: AssessedUncertaintyLevel;
  uncertaintyNote: string;
  canDetermine: string[];
  cannotDetermine: string[];
  storageRecommendation: string;
  caloriesNote: string;
  keyNutrients: string[];
  medicalGuidance: string[];
  healthVerdict?: HealthVerdict;
  healthScore?: number;
  healthSummary?: string;
  fssaiBasisLabel?: string;
  nutritionFactors?: string[];
  fssaiIngredients?: string[];
  fssaiComparisons?: string[];
  contextPurchaseDate: string;
  contextOpeningDate: string;
  contextStorageConditions: string;
  modelVersion: string;
  createdAt: string;
}

// 5. Smart Kitchen Saved Recipe (/users/{userId}/recipes/{recipeId})
export interface NutriSavedRecipe {
  id: string;
  ownerId: string;
  title: string;
  prepMinutes: number;
  servings: number;
  healthPriorityInput: number;
  tastePriorityInput: number;
  healthMatchScore: number;
  tasteMatchScore: number;
  calories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  fiberGrams?: number;
  sugarGrams?: number;
  sodiumMg?: number;
  saturatedFatGrams?: number;
  nutritionExplanation: string;
  availableIngredients: string[];
  missingIngredients: string[];
  usedInventoryIds: string[];
  steps: string[];
  allergyWarnings: string[];
  compatibilityStatus: CompatibilityStatus;
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
}

// 6. Guided Cooking Mode Session (/users/{userId}/cookingSessions/{sessionId})
export interface NutriCookingSession {
  id: string;
  ownerId: string;
  recipeId: string;
  recipeTitle: string;
  status: 'in_progress' | 'completed' | 'cancelled';
  totalMinutes: number;
  completedStepIndices: number[];
  inventoryUpdated: boolean;
  createdAt: string;
  updatedAt: string;
}

// 7. Optional Sensitive Personal Nutrition Profile (/users/{userId}/nutrition/profile)
export interface NutriNutritionProfile {
  ownerId: string;
  enabled: boolean;
  age?: number;
  allergies: string[];
  intolerances: string[];
  dietaryPreferences: string[];
  medicalConditions: string[];
  customRestrictions: string[];
  healthcareGuidanceNote: string;
  proteinTargetGrams: number;
  fiberTargetGrams: number;
  maxCaloriesPerServing?: number;
  maxSugarGrams?: number;
  maxCarbsGrams?: number;
  maxSodiumMg?: number;
  maxSaturatedFatGrams?: number;
  minConfidenceThreshold?: number;
  minRecipeMatchScore?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ThresholdAlertItem {
  metric: string;
  label: string;
  actual: number;
  limit: number;
  unit: string;
  status: 'near' | 'exceeded';
  detail: string;
}

export interface VisualInspectionSummary {
  visibleConditionSummary: string;
  abnormalities: string[];
  hasConcerningVisualCues: boolean;
}

export interface DetectedFoodItem {
  name: string;
  category: FoodCategory;
  estimatedPortion: string;
  quantityAmount: number;
  quantityUnit: string;
  suggestedStorageLocation: string;
  calories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  fiberGrams: number;
  sugarGrams: number;
  sodiumMg: number;
  confidence: number;
  visibleCues: string;
}

export interface MealMacroTotals {
  calories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  fiberGrams: number;
  sugarGrams: number;
  sodiumMg: number;
}

export interface FoodClassificationResult {
  isFoodDetected: boolean;
  detectedName: string;
  detectedCategory: FoodCategory;
  alternativeCandidates: string[];
  classificationConfidence: number;
  suggestedStorageLocation: string;
  suggestedQuantityAmount: number;
  suggestedQuantityUnit: string;
  clarifyingQuestions: string[];
  visualInspection?: VisualInspectionSummary;
  detectedItems?: DetectedFoodItem[];
  mealTotals?: MealMacroTotals;
  nutrientsPer100g?: BarcodeNutrients;
  healthEvaluation?: HealthEvaluation | null;
  fssaiComparison?: FssaiComparison | null;
  fssaiIngredients?: FssaiIngredientEstimate[];
}

export interface AnalyzeFoodResponse {
  visibleCondition: string;
  abnormalities: string[];
  estimatedFreshness: string;
  freshnessStatusLabel:
    | 'Peak'
    | 'Fresh'
    | 'Use soon'
    | 'Inspect carefully'
    | 'Avoid use';
  suitabilityStatus: AssessedSuitabilityStatus;
  confidenceScore: number;
  uncertaintyLevel: AssessedUncertaintyLevel;
  uncertaintyNote: string;
  canDetermine: string[];
  cannotDetermine: string[];
  storageRecommendation: string;
  caloriesNote: string;
  nutrients?: FoodNutrientEstimate;
  nutrientsPer100g?: BarcodeNutrients;
  healthEvaluation?: HealthEvaluation | null;
  fssaiComparison?: FssaiComparison | null;
  fssaiIngredients?: FssaiIngredientEstimate[];
  keyNutrients: string[];
  medicalGuidance: MedicalConditionGuidance[];
  thresholdAlerts?: ThresholdAlertItem[];
  belowConfidenceThreshold?: boolean;
  modelVersion: string;
}

export interface BarcodeNutrients {
  calories: number;
  proteinGrams: number;
  carbsGrams: number;
  sugarGrams: number;
  fatGrams: number;
  saturatedFatGrams: number;
  fiberGrams: number;
  sodiumMg: number;
  saltGrams: number;
}

export interface BarcodeProductInfo {
  barcode: string;
  productName: string;
  brand: string;
  quantity: string;
  servingSize: string;
  category: FoodCategory;
  suggestedStorageLocation: string;
  imageUrl: string | null;
  nutriScore: 'A' | 'B' | 'C' | 'D' | 'E' | null;
  novaGroup: 1 | 2 | 3 | 4 | null;
  novaLabel: string | null;
  ecoScore: 'A' | 'B' | 'C' | 'D' | 'E' | null;
  nutrientsPer100g: BarcodeNutrients;
  nutrientsPerServing: BarcodeNutrients | null;
  nutrientLevels: {
    fat: string | null;
    saturatedFat: string | null;
    sugars: string | null;
    salt: string | null;
  };
  ingredientsText: string;
  allergens: string[];
  traces: string[];
  additives: string[];
  labels: string[];
  packaging: string;
  countries: string;
  stores: string;
  healthSummary: string;
  healthEvaluation?: HealthEvaluation | null;
  fssaiComparison?: FssaiComparison | null;
  fssaiIngredients?: FssaiIngredientEstimate[];
  storageRecommendation: string;
  caloriesNote: string;
  keyNutrients: string[];
  medicalGuidance: MedicalConditionGuidance[];
  thresholdAlerts?: ThresholdAlertItem[];
  source: string;
}

export interface SubstitutionOption {
  substitute: string;
  ratio: string;
  inInventory: boolean;
  nutritionNote: string;
}

export const FOOD_CATEGORIES: { value: FoodCategory; label: string }[] = [
  { value: 'produce', label: 'Produce' },
  { value: 'dairy', label: 'Dairy & Eggs' },
  { value: 'bakery', label: 'Bakery' },
  { value: 'protein', label: 'Protein' },
  { value: 'pantry', label: 'Pantry' },
  { value: 'prepared', label: 'Prepared' },
  { value: 'beverage', label: 'Beverage' },
  { value: 'other', label: 'Other' },
];

export const VALID_FOOD_CATEGORY_SET = new Set<FoodCategory>(
  FOOD_CATEGORIES.map((c) => c.value)
);

export const STORAGE_LOCATIONS = [
  'Fridge',
  'Crisper Drawer',
  'Freezer',
  'Pantry',
  'Countertop',
  'Cool Dark Shelf',
] as const;

export const MEDICAL_CONDITION_PRESETS = [
  'Type 2 Diabetes',
  'Hypertension (High BP)',
  'High Cholesterol',
  'Heart Disease',
  'Kidney Disease (CKD)',
  'Celiac Disease',
  'Gout / High Uric Acid',
  'GERD / Acid Reflux',
  'IBS / Low FODMAP',
  'PCOS / Insulin Resistance',
  'Hypothyroidism',
  'Pregnancy Nutrition',
] as const;

export function serializeMedicalGuidance(
  items: MedicalConditionGuidance[]
): string[] {
  return items
    .slice(0, 10)
    .map(
      (g) =>
        `${g.condition.replace(/\|/g, '/').trim()} | ${g.verdict} | ${g.reason.replace(/\|/g, '/').trim()}`
    );
}

export function parseMedicalGuidance(
  lines: string[]
): MedicalConditionGuidance[] {
  return lines
    .map((line) => {
      const parts = line.split('|').map((p) => p.trim());
      if (parts.length < 3) {
        return {
          condition: 'General Health',
          verdict: 'Eat with caution' as MedicalVerdict,
          reason: line.trim(),
        };
      }
      const rawVerdict = parts[1];
      const verdict: MedicalVerdict =
        rawVerdict === 'Generally compatible' ||
        rawVerdict === 'Eat with caution' ||
        rawVerdict === 'Generally avoid'
          ? rawVerdict
          : 'Eat with caution';
      return {
        condition: parts[0] || 'Health Condition',
        verdict,
        reason: parts.slice(2).join(' — '),
      };
    })
    .filter((item) => item.reason.length > 0);
}

const sanitizeField = (val: unknown, fallback = ''): string =>
  String(val ?? fallback)
    .replace(/\|/g, '/')
    .replace(/\s+/g, ' ')
    .trim();

export function serializeNutritionFactors(
  evaluation?: HealthEvaluation | null
): string[] {
  if (!evaluation) return [];
  const merged = [
    ...(evaluation.negativeFactors || []),
    ...(evaluation.positiveFactors || []),
  ].slice(0, 12);
  return merged.map((f) => {
    const polarity = f.polarity === '+' ? '+' : '-';
    return `${polarity} | ${sanitizeField(f.factor).slice(0, 60)} | ${sanitizeField(f.detail).slice(0, 150)}`.slice(
      0,
      240
    );
  });
}

export function parseNutritionFactors(lines: string[]): HealthFactorItem[] {
  return (lines || [])
    .map((line): HealthFactorItem | null => {
      const parts = line.split('|').map((p) => p.trim());
      if (parts.length < 3) return null;
      const polarity: '+' | '-' = parts[0] === '+' ? '+' : '-';
      return {
        polarity,
        factor: parts[1] || 'Nutrition Factor',
        detail: parts.slice(2).join(' — '),
      };
    })
    .filter((item): item is HealthFactorItem => Boolean(item && item.detail));
}

export function serializeFssaiIngredients(
  items?: FssaiIngredientEstimate[] | null
): string[] {
  if (!Array.isArray(items)) return [];
  return items.slice(0, 12).map((item) => {
    const name = sanitizeField(item.name, 'Ingredient').slice(0, 70);
    const pct = Number.isFinite(Number(item.avgPercent))
      ? Number(item.avgPercent).toFixed(1)
      : '0';
    const g = Number.isFinite(Number(item.avgGramsPer100g))
      ? Number(item.avgGramsPer100g).toFixed(1)
      : pct;
    const note = sanitizeField(item.sourceNote || item.role || 'FSSAI QUID avg').slice(
      0,
      90
    );
    return `${name} | ${pct} | ${g} | ${note}`.slice(0, 220);
  });
}

export function parseFssaiIngredients(
  lines: string[]
): FssaiIngredientEstimate[] {
  return (lines || [])
    .map((line): FssaiIngredientEstimate | null => {
      const parts = line.split('|').map((p) => p.trim());
      if (parts.length < 3) return null;
      const avgPercent = Number(parts[1]);
      const avgGramsPer100g = Number(parts[2]);
      return {
        name: parts[0] || 'Ingredient',
        avgPercent: Number.isFinite(avgPercent) ? avgPercent : 0,
        avgGramsPer100g: Number.isFinite(avgGramsPer100g)
          ? avgGramsPer100g
          : Number.isFinite(avgPercent)
            ? avgPercent
            : 0,
        sourceNote: parts.slice(3).join(' — ') || 'FSSAI average estimate',
      };
    })
    .filter(
      (item): item is FssaiIngredientEstimate =>
        Boolean(item && item.name.length > 0)
    );
}

export function serializeFssaiComparisons(
  comp?: FssaiComparison | null
): string[] {
  if (!comp || !Array.isArray(comp.items)) return [];
  return comp.items.slice(0, 10).map((it) => {
    return [
      sanitizeField(it.nutrient).slice(0, 28),
      sanitizeField(it.label).slice(0, 32),
      Number.isFinite(Number(it.actual)) ? String(it.actual) : '0',
      sanitizeField(it.unit).slice(0, 10),
      sanitizeField(it.standardLabel).slice(0, 40),
      Number.isFinite(Number(it.standardMin)) ? String(it.standardMin) : '0',
      Number.isFinite(Number(it.standardMax)) ? String(it.standardMax) : '0',
      it.status,
      it.assessment,
      sanitizeField(it.deltaText).slice(0, 80),
    ]
      .join(' | ')
      .slice(0, 260);
  });
}

export function parseFssaiComparisons(
  lines: string[],
  basisLabel = 'per 100g'
): FssaiComparison | null {
  if (!Array.isArray(lines) || lines.length === 0) return null;
  const items: FssaiNutrientComparisonItem[] = [];
  for (const line of lines) {
    const parts = line.split('|').map((p) => p.trim());
    if (parts.length < 10) continue;
    const rawStatus = parts[7];
    const status: FssaiNutrientStatus =
      rawStatus === 'more' || rawStatus === 'less' ? rawStatus : 'within';
    const rawAss = parts[8];
    const assessment: FssaiNutrientAssessment =
      rawAss === 'beneficial' ||
      rawAss === 'optimal' ||
      rawAss === 'neutral' ||
      rawAss === 'caution' ||
      rawAss === 'high_concern' ||
      rawAss === 'low_concern'
        ? rawAss
        : 'optimal';
    items.push({
      nutrient: parts[0],
      label: parts[1],
      actual: Number(parts[2]) || 0,
      unit: parts[3],
      standardLabel: parts[4],
      standardMin: Number(parts[5]) || 0,
      standardMax: Number(parts[6]) || 0,
      status,
      assessment,
      deltaText: parts.slice(9).join(' — '),
    });
  }
  if (items.length === 0) return null;
  return {
    basisLabel: basisLabel || 'per 100g',
    items,
    moreCount: items.filter((i) => i.status === 'more').length,
    lessCount: items.filter((i) => i.status === 'less').length,
    concernExcessCount: items.filter(
      (i) => i.assessment === 'high_concern' || i.assessment === 'caution'
    ).length,
    concernDeficientCount: items.filter((i) => i.assessment === 'low_concern')
      .length,
  };
}

export function normalizeCategory(input: string): FoodCategory {
  const lower = String(input || '')
    .trim()
    .toLowerCase() as FoodCategory;
  return VALID_FOOD_CATEGORY_SET.has(lower) ? lower : 'other';
}

export function formatCategoryLabel(category: string): string {
  const found = FOOD_CATEGORIES.find(
    (c) => c.value === category.toLowerCase()
  );
  if (found) return found.label;
  return category
    ? category.charAt(0).toUpperCase() + category.slice(1)
    : 'Other';
}

export function formatSuitabilityLabel(status: SuitabilityStatus): string {
  switch (status) {
    case 'suitable_for_use':
      return 'Suitable for use';
    case 'inspect_carefully':
      return 'Inspect carefully';
    case 'do_not_recommend':
      return 'Do not recommend';
    default:
      return 'Unassessed';
  }
}

export function formatRelativeDate(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function createSafeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || 'id';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  return `${cleanPrefix}_${rand}`.slice(0, 64);
}
