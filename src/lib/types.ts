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
