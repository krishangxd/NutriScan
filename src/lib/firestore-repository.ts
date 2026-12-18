import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User as FirebaseUser } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  createSafeId,
  normalizeCategory,
  type AssessedSuitabilityStatus,
  type AssessedUncertaintyLevel,
  type CompatibilityStatus,
  type ConsumptionStatus,
  type FoodCategory,
  type HealthVerdict,
  type NutriCookingSession,
  type NutriFoodItem,
  type NutriNutritionProfile,
  type NutriSavedRecipe,
  type NutriScanAssessment,
  type NutriUserAccount,
  type NutriUserPrivateInfo,
  type SuitabilityStatus,
  type UncertaintyLevel,
} from './types';
import {
  DEFAULT_NUTRITION_THRESHOLDS,
  THRESHOLD_BOUNDS,
  normalizeThresholds,
  validateAgeInput,
} from './nutrition-thresholds';

function clampString(value: unknown, maxLen: number, fallback = ''): string {
  const s = typeof value === 'string' ? value.trim() : fallback;
  return s.slice(0, maxLen);
}

function clampNonEmptyString(
  value: unknown,
  maxLen: number,
  fallback: string
): string {
  const s = clampString(value, maxLen, '');
  return s.length > 0 ? s : fallback.slice(0, maxLen);
}

function clampStringList(
  list: unknown,
  maxItems: number,
  maxItemLen = 220
): string[] {
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => clampString(item, maxItemLen, ''))
    .filter((item) => item.length > 0)
    .slice(0, maxItems);
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function clampNumber(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100));
}

function timestampToIso(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function mapAccount(data: Record<string, unknown>): NutriUserAccount {
  return {
    uid: String(data.uid || ''),
    displayName: String(data.displayName || 'NutriScan User'),
    onboardingCompleted: Boolean(data.onboardingCompleted),
    metricUnits: data.metricUnits !== false,
    freshnessReminders: data.freshnessReminders !== false,
    keepPhotosLocal: data.keepPhotosLocal !== false,
    themePreference: data.themePreference === 'dark' ? 'dark' : 'light',
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function mapPrivateInfo(data: Record<string, unknown>): NutriUserPrivateInfo {
  return {
    uid: String(data.uid || ''),
    email: String(data.email || ''),
    photoUrl: String(data.photoUrl || ''),
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function mapFoodItem(id: string, data: Record<string, unknown>): NutriFoodItem {
  return {
    id,
    ownerId: String(data.ownerId || ''),
    name: String(data.name || 'Food Item'),
    category: normalizeCategory(String(data.category || 'other')),
    quantityAmount: Number(data.quantityAmount ?? 1),
    quantityUnit: String(data.quantityUnit || 'item'),
    purchaseDate: String(data.purchaseDate || ''),
    openingDate: String(data.openingDate || ''),
    storageLocation: String(data.storageLocation || 'Fridge'),
    storageConditions: String(data.storageConditions || ''),
    consumptionStatus:
      data.consumptionStatus === 'consumed' ||
      data.consumptionStatus === 'discarded'
        ? data.consumptionStatus
        : 'active',
    latestSuitability:
      data.latestSuitability === 'suitable_for_use' ||
      data.latestSuitability === 'inspect_carefully' ||
      data.latestSuitability === 'do_not_recommend'
        ? data.latestSuitability
        : 'unassessed',
    latestConditionSummary: String(data.latestConditionSummary || ''),
    latestFreshnessWindow: String(data.latestFreshnessWindow || ''),
    latestConfidence: Number(data.latestConfidence ?? 0),
    latestUncertaintyLevel:
      data.latestUncertaintyLevel === 'Low' ||
      data.latestUncertaintyLevel === 'Moderate' ||
      data.latestUncertaintyLevel === 'High'
        ? data.latestUncertaintyLevel
        : 'Unassessed',
    photoId: String(data.photoId || ''),
    scanCount: Number(data.scanCount ?? 0),
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function mapScanAssessment(
  id: string,
  data: Record<string, unknown>
): NutriScanAssessment {
  return {
    id,
    ownerId: String(data.ownerId || ''),
    foodItemId: String(data.foodItemId || ''),
    capturedSource: data.capturedSource === 'gallery' ? 'gallery' : 'camera',
    photoId: String(data.photoId || ''),
    detectedName: String(data.detectedName || ''),
    detectedCategory: String(data.detectedCategory || 'other'),
    visibleCondition: String(data.visibleCondition || ''),
    abnormalities: Array.isArray(data.abnormalities)
      ? data.abnormalities.map(String)
      : [],
    estimatedFreshness: String(data.estimatedFreshness || ''),
    suitabilityStatus:
      data.suitabilityStatus === 'do_not_recommend' ||
      data.suitabilityStatus === 'inspect_carefully'
        ? data.suitabilityStatus
        : 'suitable_for_use',
    confidenceScore: Number(data.confidenceScore ?? 0),
    uncertaintyLevel:
      data.uncertaintyLevel === 'Low' || data.uncertaintyLevel === 'High'
        ? data.uncertaintyLevel
        : 'Moderate',
    uncertaintyNote: String(data.uncertaintyNote || ''),
    canDetermine: Array.isArray(data.canDetermine)
      ? data.canDetermine.map(String)
      : [],
    cannotDetermine: Array.isArray(data.cannotDetermine)
      ? data.cannotDetermine.map(String)
      : [],
    storageRecommendation: String(data.storageRecommendation || ''),
    caloriesNote: String(data.caloriesNote || ''),
    keyNutrients: Array.isArray(data.keyNutrients)
      ? data.keyNutrients.map(String)
      : [],
    medicalGuidance: Array.isArray(data.medicalGuidance)
      ? data.medicalGuidance.map(String)
      : [],
    healthVerdict:
      data.healthVerdict === 'Healthy' ||
      data.healthVerdict === 'Moderately Healthy' ||
      data.healthVerdict === 'Unhealthy'
        ? data.healthVerdict
        : undefined,
    healthScore:
      typeof data.healthScore === 'number'
        ? Number(data.healthScore)
        : undefined,
    healthSummary:
      typeof data.healthSummary === 'string' ? data.healthSummary : undefined,
    fssaiBasisLabel:
      typeof data.fssaiBasisLabel === 'string'
        ? data.fssaiBasisLabel
        : undefined,
    nutritionFactors: Array.isArray(data.nutritionFactors)
      ? data.nutritionFactors.map(String)
      : undefined,
    fssaiIngredients: Array.isArray(data.fssaiIngredients)
      ? data.fssaiIngredients.map(String)
      : undefined,
    fssaiComparisons: Array.isArray(data.fssaiComparisons)
      ? data.fssaiComparisons.map(String)
      : undefined,
    contextPurchaseDate: String(data.contextPurchaseDate || ''),
    contextOpeningDate: String(data.contextOpeningDate || ''),
    contextStorageConditions: String(data.contextStorageConditions || ''),
    modelVersion: String(data.modelVersion || 'gemini-4-hydrogen'),
    createdAt: timestampToIso(data.createdAt),
  };
}

function mapSavedRecipe(
  id: string,
  data: Record<string, unknown>
): NutriSavedRecipe {
  return {
    id,
    ownerId: String(data.ownerId || ''),
    title: String(data.title || 'Recipe'),
    prepMinutes: Number(data.prepMinutes ?? 20),
    servings: Number(data.servings ?? 2),
    healthPriorityInput: Number(data.healthPriorityInput ?? 70),
    tastePriorityInput: Number(data.tastePriorityInput ?? 70),
    healthMatchScore: Number(data.healthMatchScore ?? 70),
    tasteMatchScore: Number(data.tasteMatchScore ?? 70),
    calories: Number(data.calories ?? 0),
    proteinGrams: Number(data.proteinGrams ?? 0),
    carbsGrams: Number(data.carbsGrams ?? 0),
    fatGrams: Number(data.fatGrams ?? 0),
    fiberGrams:
      typeof data.fiberGrams === 'number' ? Number(data.fiberGrams) : undefined,
    sugarGrams:
      typeof data.sugarGrams === 'number' ? Number(data.sugarGrams) : undefined,
    sodiumMg:
      typeof data.sodiumMg === 'number' ? Number(data.sodiumMg) : undefined,
    saturatedFatGrams:
      typeof data.saturatedFatGrams === 'number'
        ? Number(data.saturatedFatGrams)
        : undefined,
    nutritionExplanation: String(data.nutritionExplanation || ''),
    availableIngredients: Array.isArray(data.availableIngredients)
      ? data.availableIngredients.map(String)
      : [],
    missingIngredients: Array.isArray(data.missingIngredients)
      ? data.missingIngredients.map(String)
      : [],
    usedInventoryIds: Array.isArray(data.usedInventoryIds)
      ? data.usedInventoryIds.map(String)
      : [],
    steps: Array.isArray(data.steps) ? data.steps.map(String) : [],
    allergyWarnings: Array.isArray(data.allergyWarnings)
      ? data.allergyWarnings.map(String)
      : [],
    compatibilityStatus:
      data.compatibilityStatus === 'blocked' ||
      data.compatibilityStatus === 'caution'
        ? data.compatibilityStatus
        : 'compatible',
    isFavorite: Boolean(data.isFavorite),
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function mapCookingSession(
  id: string,
  data: Record<string, unknown>
): NutriCookingSession {
  return {
    id,
    ownerId: String(data.ownerId || ''),
    recipeId: String(data.recipeId || ''),
    recipeTitle: String(data.recipeTitle || ''),
    status:
      data.status === 'completed' || data.status === 'cancelled'
        ? data.status
        : 'in_progress',
    totalMinutes: Number(data.totalMinutes ?? 20),
    completedStepIndices: Array.isArray(data.completedStepIndices)
      ? data.completedStepIndices.map((v) => Math.round(Number(v)))
      : [],
    inventoryUpdated: Boolean(data.inventoryUpdated),
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

function mapNutritionProfile(
  uid: string,
  data: Record<string, unknown>
): NutriNutritionProfile {
  const thresholds = normalizeThresholds({
    maxCaloriesPerServing:
      typeof data.maxCaloriesPerServing === 'number'
        ? data.maxCaloriesPerServing
        : undefined,
    maxSugarGrams:
      typeof data.maxSugarGrams === 'number' ? data.maxSugarGrams : undefined,
    maxCarbsGrams:
      typeof data.maxCarbsGrams === 'number' ? data.maxCarbsGrams : undefined,
    maxSodiumMg:
      typeof data.maxSodiumMg === 'number' ? data.maxSodiumMg : undefined,
    maxSaturatedFatGrams:
      typeof data.maxSaturatedFatGrams === 'number'
        ? data.maxSaturatedFatGrams
        : undefined,
    minConfidenceThreshold:
      typeof data.minConfidenceThreshold === 'number'
        ? data.minConfidenceThreshold
        : undefined,
    minRecipeMatchScore:
      typeof data.minRecipeMatchScore === 'number'
        ? data.minRecipeMatchScore
        : undefined,
  });

  const parsedAge =
    typeof data.age === 'number' ? validateAgeInput(data.age).age : undefined;

  return {
    ownerId: String(data.ownerId || uid),
    enabled: Boolean(data.enabled),
    ...(parsedAge !== undefined ? { age: parsedAge } : {}),
    allergies: Array.isArray(data.allergies) ? data.allergies.map(String) : [],
    intolerances: Array.isArray(data.intolerances)
      ? data.intolerances.map(String)
      : [],
    dietaryPreferences: Array.isArray(data.dietaryPreferences)
      ? data.dietaryPreferences.map(String)
      : [],
    medicalConditions: Array.isArray(data.medicalConditions)
      ? data.medicalConditions.map(String)
      : [],
    customRestrictions: Array.isArray(data.customRestrictions)
      ? data.customRestrictions.map(String)
      : [],
    healthcareGuidanceNote: String(data.healthcareGuidanceNote || ''),
    proteinTargetGrams: Number(data.proteinTargetGrams ?? 75),
    fiberTargetGrams: Number(data.fiberTargetGrams ?? 28),
    ...thresholds,
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
  };
}

export function defaultNutritionProfile(uid: string): NutriNutritionProfile {
  const now = new Date().toISOString();
  return {
    ownerId: uid,
    enabled: false,
    allergies: [],
    intolerances: [],
    dietaryPreferences: [],
    medicalConditions: [],
    customRestrictions: [],
    healthcareGuidanceNote: '',
    proteinTargetGrams: 75,
    fiberTargetGrams: 28,
    ...DEFAULT_NUTRITION_THRESHOLDS,
    createdAt: now,
    updatedAt: now,
  };
}

// =========================================================================
// 1. User Account & Private Info
// =========================================================================

export async function bootstrapUserDocuments(fbUser: FirebaseUser): Promise<{
  account: NutriUserAccount;
  privateInfo: NutriUserPrivateInfo;
  nutritionProfile: NutriNutritionProfile;
  nutritionDocExists: boolean;
}> {
  const uid = fbUser.uid;
  const accountPath = `users/${uid}`;
  const privatePath = `users/${uid}/private/account`;
  const nutritionPath = `users/${uid}/nutrition/profile`;

  const accountRef = doc(db, 'users', uid);
  const privateRef = doc(db, 'users', uid, 'private', 'account');
  const nutritionRef = doc(db, 'users', uid, 'nutrition', 'profile');

  // 1a. Account doc
  let account: NutriUserAccount;
  try {
    const snap = await getDoc(accountRef);
    if (!snap.exists()) {
      const displayName = clampNonEmptyString(
        fbUser.displayName || fbUser.email?.split('@')[0],
        100,
        'NutriScan User'
      );
      await setDoc(accountRef, {
        uid,
        displayName,
        onboardingCompleted: false,
        metricUnits: true,
        freshnessReminders: true,
        keepPhotosLocal: true,
        themePreference: 'light',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const freshSnap = await getDoc(accountRef);
      account = mapAccount((freshSnap.data() || {}) as Record<string, unknown>);
    } else {
      account = mapAccount(snap.data() as Record<string, unknown>);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, accountPath);
  }

  // 1b. Private PII doc
  let privateInfo: NutriUserPrivateInfo;
  try {
    const email = clampNonEmptyString(
      fbUser.email,
      200,
      `${uid}@nutriscan.app`
    );
    const photoUrl = clampString(fbUser.photoURL, 500, '');
    const snap = await getDoc(privateRef);
    if (!snap.exists()) {
      await setDoc(privateRef, {
        uid,
        email,
        photoUrl,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const freshSnap = await getDoc(privateRef);
      privateInfo = mapPrivateInfo(
        (freshSnap.data() || {}) as Record<string, unknown>
      );
    } else {
      const existing = mapPrivateInfo(snap.data() as Record<string, unknown>);
      if (existing.email !== email || existing.photoUrl !== photoUrl) {
        await updateDoc(privateRef, {
          email,
          photoUrl,
          updatedAt: serverTimestamp(),
        });
        privateInfo = {
          ...existing,
          email,
          photoUrl,
          updatedAt: new Date().toISOString(),
        };
      } else {
        privateInfo = existing;
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, privatePath);
  }

  // 1c. Optional Nutrition Profile doc
  let nutritionProfile: NutriNutritionProfile;
  let nutritionDocExists = false;
  try {
    const snap = await getDoc(nutritionRef);
    if (snap.exists()) {
      nutritionDocExists = true;
      nutritionProfile = mapNutritionProfile(
        uid,
        snap.data() as Record<string, unknown>
      );
    } else {
      nutritionProfile = defaultNutritionProfile(uid);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, nutritionPath);
  }

  return { account, privateInfo, nutritionProfile, nutritionDocExists };
}

export async function completeUserOnboarding(
  uid: string,
  currentAccount: NutriUserAccount,
  displayName?: string
): Promise<NutriUserAccount> {
  const accountPath = `users/${uid}`;
  const accountRef = doc(db, 'users', uid);
  const trimmedName = displayName?.trim()
    ? clampNonEmptyString(displayName, 100, currentAccount.displayName)
    : currentAccount.displayName;

  try {
    // Respect separate affectedKeys branches in firestore.rules:
    // 1. Optional displayName update
    if (trimmedName !== currentAccount.displayName) {
      await updateDoc(accountRef, {
        displayName: trimmedName,
        updatedAt: serverTimestamp(),
      });
    }
    // 2. Onboarding completion toggle
    await updateDoc(accountRef, {
      onboardingCompleted: true,
      updatedAt: serverTimestamp(),
    });
    return {
      ...currentAccount,
      displayName: trimmedName,
      onboardingCompleted: true,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, accountPath);
  }
}

export async function updateUserAccountSettings(
  uid: string,
  currentAccount: NutriUserAccount,
  patch: Partial<
    Pick<
      NutriUserAccount,
      | 'displayName'
      | 'metricUnits'
      | 'freshnessReminders'
      | 'keepPhotosLocal'
      | 'themePreference'
    >
  >
): Promise<NutriUserAccount> {
  const accountPath = `users/${uid}`;
  const accountRef = doc(db, 'users', uid);

  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.displayName !== undefined) {
    payload.displayName = clampNonEmptyString(
      patch.displayName,
      100,
      currentAccount.displayName
    );
  }
  if (patch.metricUnits !== undefined) {
    payload.metricUnits = Boolean(patch.metricUnits);
  }
  if (patch.freshnessReminders !== undefined) {
    payload.freshnessReminders = Boolean(patch.freshnessReminders);
  }
  if (patch.keepPhotosLocal !== undefined) {
    payload.keepPhotosLocal = Boolean(patch.keepPhotosLocal);
  }
  if (patch.themePreference !== undefined) {
    payload.themePreference =
      patch.themePreference === 'dark' ? 'dark' : 'light';
  }

  try {
    await updateDoc(accountRef, payload);
    return {
      ...currentAccount,
      ...patch,
      displayName:
        typeof payload.displayName === 'string'
          ? payload.displayName
          : currentAccount.displayName,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, accountPath);
  }
}

// =========================================================================
// 2. Food Items & Immutable Scan History
// =========================================================================

export async function listFoodItems(uid: string): Promise<NutriFoodItem[]> {
  const path = `users/${uid}/foodItems`;
  try {
    const q = query(
      collection(db, 'users', uid, 'foodItems'),
      where('ownerId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapFoodItem(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getFoodItemById(
  uid: string,
  itemId: string
): Promise<NutriFoodItem | null> {
  const path = `users/${uid}/foodItems/${itemId}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'foodItems', itemId));
    if (!snap.exists()) return null;
    return mapFoodItem(snap.id, snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createManualFoodItem(
  uid: string,
  input: {
    name: string;
    category: FoodCategory;
    quantityAmount: number;
    quantityUnit: string;
    purchaseDate?: string;
    openingDate?: string;
    storageLocation: string;
    storageConditions?: string;
  }
): Promise<NutriFoodItem> {
  const itemId = createSafeId('food');
  const path = `users/${uid}/foodItems/${itemId}`;
  const nowIso = new Date().toISOString();

  const record = {
    ownerId: uid,
    name: clampNonEmptyString(input.name, 120, 'Food Item'),
    category: normalizeCategory(input.category),
    quantityAmount: clampNumber(input.quantityAmount, 0, 10000, 1),
    quantityUnit: clampNonEmptyString(input.quantityUnit, 32, 'item'),
    purchaseDate: clampString(input.purchaseDate, 32, ''),
    openingDate: clampString(input.openingDate, 32, ''),
    storageLocation: clampNonEmptyString(input.storageLocation, 80, 'Fridge'),
    storageConditions: clampString(input.storageConditions, 240, ''),
    consumptionStatus: 'active' as ConsumptionStatus,
    latestSuitability: 'unassessed' as SuitabilityStatus,
    latestConditionSummary: 'Manually added — scan anytime for visual check.',
    latestFreshnessWindow: 'Not yet assessed visually',
    latestConfidence: 0,
    latestUncertaintyLevel: 'Unassessed' as UncertaintyLevel,
    photoId: '',
    scanCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'foodItems', itemId), record);
    return {
      ...record,
      id: itemId,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveScannedFoodAndAssessment(
  uid: string,
  input: {
    existingItem?: NutriFoodItem | null;
    name: string;
    category: FoodCategory;
    quantityAmount: number;
    quantityUnit: string;
    purchaseDate: string;
    openingDate: string;
    storageLocation: string;
    storageConditions: string;
    capturedSource: 'camera' | 'gallery';
    photoId: string;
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
    keyNutrients?: string[];
    medicalGuidance?: string[];
    healthVerdict?: HealthVerdict;
    healthScore?: number;
    healthSummary?: string;
    fssaiBasisLabel?: string;
    nutritionFactors?: string[];
    fssaiIngredients?: string[];
    fssaiComparisons?: string[];
    modelVersion: string;
  }
): Promise<{ foodItem: NutriFoodItem; scan: NutriScanAssessment }> {
  const isRescan = Boolean(input.existingItem);
  const itemId = input.existingItem
    ? input.existingItem.id
    : createSafeId('food');
  const scanId = createSafeId('scan');
  const itemRef = doc(db, 'users', uid, 'foodItems', itemId);
  const scanRef = doc(db, 'users', uid, 'foodItems', itemId, 'scans', scanId);
  const path = `users/${uid}/foodItems/${itemId}/scans/${scanId}`;
  const nowIso = new Date().toISOString();

  const cleanPhotoId = clampString(input.photoId, 64, '');
  const cleanPurchase = clampString(input.purchaseDate, 32, '');
  const cleanOpening = clampString(input.openingDate, 32, '');
  const cleanConditions = clampString(input.storageConditions, 240, '');
  const cleanVisible = clampNonEmptyString(
    input.visibleCondition,
    500,
    'Surface condition visually reviewed.'
  );
  const cleanFreshness = clampNonEmptyString(
    input.estimatedFreshness,
    300,
    'Estimated freshness depends on storage conditions.'
  );
  const cleanConfidence = clampInt(input.confidenceScore, 0, 100, 70);
  const cleanCategory = normalizeCategory(input.category);
  const cleanName = clampNonEmptyString(input.name, 120, 'Scanned Food');

  const scanPayload = {
    ownerId: uid,
    foodItemId: itemId,
    capturedSource: input.capturedSource,
    photoId: cleanPhotoId,
    detectedName: cleanName,
    detectedCategory: cleanCategory,
    visibleCondition: cleanVisible,
    abnormalities: clampStringList(input.abnormalities, 10, 180),
    estimatedFreshness: cleanFreshness,
    suitabilityStatus: input.suitabilityStatus,
    confidenceScore: cleanConfidence,
    uncertaintyLevel: input.uncertaintyLevel,
    uncertaintyNote: clampNonEmptyString(
      input.uncertaintyNote,
      400,
      'Visual assessment cannot detect invisible pathogens or internal spoilage.'
    ),
    canDetermine: clampStringList(input.canDetermine, 6, 180),
    cannotDetermine: clampStringList(input.cannotDetermine, 6, 180),
    storageRecommendation: clampNonEmptyString(
      input.storageRecommendation,
      500,
      'Store cleanly at appropriate temperature and check aroma before use.'
    ),
    caloriesNote: clampString(input.caloriesNote, 160, ''),
    keyNutrients: clampStringList(input.keyNutrients ?? [], 24, 140),
    medicalGuidance: clampStringList(input.medicalGuidance ?? [], 10, 240),
    ...(input.healthVerdict
      ? {
          healthVerdict: input.healthVerdict,
          healthScore: clampInt(input.healthScore ?? 70, 0, 100, 70),
          healthSummary: clampString(input.healthSummary, 400, ''),
        }
      : {}),
    ...(input.fssaiBasisLabel
      ? { fssaiBasisLabel: clampString(input.fssaiBasisLabel, 24, 'per 100g') }
      : {}),
    ...(input.nutritionFactors && input.nutritionFactors.length > 0
      ? {
          nutritionFactors: clampStringList(
            input.nutritionFactors,
            12,
            240
          ),
        }
      : {}),
    ...(input.fssaiIngredients && input.fssaiIngredients.length > 0
      ? {
          fssaiIngredients: clampStringList(
            input.fssaiIngredients,
            12,
            220
          ),
        }
      : {}),
    ...(input.fssaiComparisons && input.fssaiComparisons.length > 0
      ? {
          fssaiComparisons: clampStringList(
            input.fssaiComparisons,
            10,
            260
          ),
        }
      : {}),
    contextPurchaseDate: cleanPurchase,
    contextOpeningDate: cleanOpening,
    contextStorageConditions: cleanConditions,
    modelVersion: clampNonEmptyString(
      input.modelVersion,
      64,
      'gemini-4-hydrogen'
    ),
    createdAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    let resultItem: NutriFoodItem;

    if (isRescan && input.existingItem) {
      const nextScanCount = Math.min(500, (input.existingItem.scanCount || 0) + 1);
      // Matches exact rescan update branch in firestore.rules
      batch.update(itemRef, {
        latestSuitability: input.suitabilityStatus,
        latestConditionSummary: clampString(cleanVisible, 400, ''),
        latestFreshnessWindow: clampString(cleanFreshness, 200, ''),
        latestConfidence: cleanConfidence,
        latestUncertaintyLevel: input.uncertaintyLevel,
        photoId: cleanPhotoId || input.existingItem.photoId,
        scanCount: nextScanCount,
        purchaseDate: cleanPurchase || input.existingItem.purchaseDate,
        openingDate: cleanOpening || input.existingItem.openingDate,
        storageConditions:
          cleanConditions || input.existingItem.storageConditions,
        updatedAt: serverTimestamp(),
      });

      resultItem = {
        ...input.existingItem,
        latestSuitability: input.suitabilityStatus,
        latestConditionSummary: clampString(cleanVisible, 400, ''),
        latestFreshnessWindow: clampString(cleanFreshness, 200, ''),
        latestConfidence: cleanConfidence,
        latestUncertaintyLevel: input.uncertaintyLevel,
        photoId: cleanPhotoId || input.existingItem.photoId,
        scanCount: nextScanCount,
        purchaseDate: cleanPurchase || input.existingItem.purchaseDate,
        openingDate: cleanOpening || input.existingItem.openingDate,
        storageConditions:
          cleanConditions || input.existingItem.storageConditions,
        updatedAt: nowIso,
      };
    } else {
      const itemPayload = {
        ownerId: uid,
        name: cleanName,
        category: cleanCategory,
        quantityAmount: clampNumber(input.quantityAmount, 0, 10000, 1),
        quantityUnit: clampNonEmptyString(input.quantityUnit, 32, 'item'),
        purchaseDate: cleanPurchase,
        openingDate: cleanOpening,
        storageLocation: clampNonEmptyString(
          input.storageLocation,
          80,
          'Fridge'
        ),
        storageConditions: cleanConditions,
        consumptionStatus: 'active' as ConsumptionStatus,
        latestSuitability: input.suitabilityStatus,
        latestConditionSummary: clampString(cleanVisible, 400, ''),
        latestFreshnessWindow: clampString(cleanFreshness, 200, ''),
        latestConfidence: cleanConfidence,
        latestUncertaintyLevel: input.uncertaintyLevel,
        photoId: cleanPhotoId,
        scanCount: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(itemRef, itemPayload);
      resultItem = {
        ...itemPayload,
        id: itemId,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
    }

    batch.set(scanRef, scanPayload);
    await batch.commit();

    return {
      foodItem: resultItem,
      scan: {
        ...scanPayload,
        id: scanId,
        createdAt: nowIso,
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateFoodItemMetadata(
  uid: string,
  item: NutriFoodItem,
  patch: {
    name: string;
    category: FoodCategory;
    quantityAmount: number;
    quantityUnit: string;
    purchaseDate: string;
    openingDate: string;
    storageLocation: string;
    storageConditions: string;
  }
): Promise<NutriFoodItem> {
  const path = `users/${uid}/foodItems/${item.id}`;
  const clean = {
    name: clampNonEmptyString(patch.name, 120, item.name),
    category: normalizeCategory(patch.category),
    quantityAmount: clampNumber(patch.quantityAmount, 0, 10000, item.quantityAmount),
    quantityUnit: clampNonEmptyString(patch.quantityUnit, 32, item.quantityUnit),
    purchaseDate: clampString(patch.purchaseDate, 32, ''),
    openingDate: clampString(patch.openingDate, 32, ''),
    storageLocation: clampNonEmptyString(
      patch.storageLocation,
      80,
      item.storageLocation
    ),
    storageConditions: clampString(patch.storageConditions, 240, ''),
  };

  try {
    await updateDoc(doc(db, 'users', uid, 'foodItems', item.id), {
      ...clean,
      updatedAt: serverTimestamp(),
    });
    return {
      ...item,
      ...clean,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateFoodItemConsumptionStatus(
  uid: string,
  item: NutriFoodItem,
  consumptionStatus: ConsumptionStatus,
  quantityAmount?: number
): Promise<NutriFoodItem> {
  const path = `users/${uid}/foodItems/${item.id}`;
  const nextQty =
    quantityAmount !== undefined
      ? clampNumber(quantityAmount, 0, 10000, item.quantityAmount)
      : item.quantityAmount;

  try {
    await updateDoc(doc(db, 'users', uid, 'foodItems', item.id), {
      consumptionStatus,
      quantityAmount: nextQty,
      updatedAt: serverTimestamp(),
    });
    return {
      ...item,
      consumptionStatus,
      quantityAmount: nextQty,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteFoodItemAndScans(
  uid: string,
  itemId: string
): Promise<void> {
  const path = `users/${uid}/foodItems/${itemId}`;
  try {
    const scansSnap = await getDocs(
      query(
        collection(db, 'users', uid, 'foodItems', itemId, 'scans'),
        where('ownerId', '==', uid),
        limit(50)
      )
    );
    const batch = writeBatch(db);
    scansSnap.docs.forEach((scanDoc) => batch.delete(scanDoc.ref));
    batch.delete(doc(db, 'users', uid, 'foodItems', itemId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listScansForFoodItem(
  uid: string,
  itemId: string
): Promise<NutriScanAssessment[]> {
  const path = `users/${uid}/foodItems/${itemId}/scans`;
  try {
    const q = query(
      collection(db, 'users', uid, 'foodItems', itemId, 'scans'),
      where('ownerId', '==', uid),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapScanAssessment(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getScanAssessmentById(
  uid: string,
  itemId: string,
  scanId: string
): Promise<NutriScanAssessment | null> {
  const path = `users/${uid}/foodItems/${itemId}/scans/${scanId}`;
  try {
    const snap = await getDoc(
      doc(db, 'users', uid, 'foodItems', itemId, 'scans', scanId)
    );
    if (!snap.exists()) return null;
    return mapScanAssessment(snap.id, snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

// =========================================================================
// 3. Smart Kitchen Recipes
// =========================================================================

export async function listSavedRecipes(uid: string): Promise<NutriSavedRecipe[]> {
  const path = `users/${uid}/recipes`;
  try {
    const q = query(
      collection(db, 'users', uid, 'recipes'),
      where('ownerId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapSavedRecipe(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveGeneratedRecipe(
  uid: string,
  input: {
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
  }
): Promise<NutriSavedRecipe> {
  const recipeId = createSafeId('rcp');
  const path = `users/${uid}/recipes/${recipeId}`;
  const nowIso = new Date().toISOString();

  const record = {
    ownerId: uid,
    title: clampNonEmptyString(input.title, 140, 'Home Kitchen Recipe'),
    prepMinutes: clampInt(input.prepMinutes, 1, 480, 20),
    servings: clampInt(input.servings, 1, 24, 2),
    healthPriorityInput: clampInt(input.healthPriorityInput, 0, 100, 70),
    tastePriorityInput: clampInt(input.tastePriorityInput, 0, 100, 70),
    healthMatchScore: clampInt(input.healthMatchScore, 0, 100, 70),
    tasteMatchScore: clampInt(input.tasteMatchScore, 0, 100, 70),
    calories: clampInt(input.calories, 0, 5000, 380),
    proteinGrams: clampInt(input.proteinGrams, 0, 500, 20),
    carbsGrams: clampInt(input.carbsGrams, 0, 500, 40),
    fatGrams: clampInt(input.fatGrams, 0, 500, 14),
    fiberGrams: clampInt(input.fiberGrams ?? 5, 0, 200, 5),
    sugarGrams: clampInt(input.sugarGrams ?? 6, 0, 300, 6),
    sodiumMg: clampInt(input.sodiumMg ?? 380, 0, 10000, 380),
    saturatedFatGrams: clampInt(input.saturatedFatGrams ?? 4, 0, 200, 4),
    nutritionExplanation: clampString(input.nutritionExplanation, 400, ''),
    availableIngredients: clampStringList(input.availableIngredients, 20, 140),
    missingIngredients: clampStringList(input.missingIngredients, 20, 140),
    usedInventoryIds: clampStringList(input.usedInventoryIds, 20, 128),
    steps: clampStringList(input.steps, 20, 320),
    allergyWarnings: clampStringList(input.allergyWarnings, 10, 220),
    compatibilityStatus: input.compatibilityStatus,
    isFavorite: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'recipes', recipeId), record);
    return {
      ...record,
      id: recipeId,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleRecipeFavorite(
  uid: string,
  recipe: NutriSavedRecipe
): Promise<NutriSavedRecipe> {
  const path = `users/${uid}/recipes/${recipe.id}`;
  const nextFav = !recipe.isFavorite;
  try {
    await updateDoc(doc(db, 'users', uid, 'recipes', recipe.id), {
      isFavorite: nextFav,
      updatedAt: serverTimestamp(),
    });
    return {
      ...recipe,
      isFavorite: nextFav,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateRecipeIngredients(
  uid: string,
  recipe: NutriSavedRecipe,
  patch: {
    availableIngredients: string[];
    missingIngredients: string[];
    allergyWarnings: string[];
    compatibilityStatus: CompatibilityStatus;
  }
): Promise<NutriSavedRecipe> {
  const path = `users/${uid}/recipes/${recipe.id}`;
  const clean = {
    availableIngredients: clampStringList(patch.availableIngredients, 20, 140),
    missingIngredients: clampStringList(patch.missingIngredients, 20, 140),
    allergyWarnings: clampStringList(patch.allergyWarnings, 10, 220),
    compatibilityStatus: patch.compatibilityStatus,
  };
  try {
    await updateDoc(doc(db, 'users', uid, 'recipes', recipe.id), {
      ...clean,
      updatedAt: serverTimestamp(),
    });
    return {
      ...recipe,
      ...clean,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSavedRecipe(
  uid: string,
  recipeId: string
): Promise<void> {
  const path = `users/${uid}/recipes/${recipeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'recipes', recipeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// =========================================================================
// 4. Guided Cooking Mode Sessions
// =========================================================================

export async function listCookingSessions(
  uid: string
): Promise<NutriCookingSession[]> {
  const path = `users/${uid}/cookingSessions`;
  try {
    const q = query(
      collection(db, 'users', uid, 'cookingSessions'),
      where('ownerId', '==', uid),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapCookingSession(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function startCookingSessionDoc(
  uid: string,
  recipe: NutriSavedRecipe
): Promise<NutriCookingSession> {
  const sessionId = createSafeId('cook');
  const path = `users/${uid}/cookingSessions/${sessionId}`;
  const nowIso = new Date().toISOString();

  const record = {
    ownerId: uid,
    recipeId: recipe.id,
    recipeTitle: clampNonEmptyString(recipe.title, 140, 'Recipe'),
    status: 'in_progress' as const,
    totalMinutes: clampInt(recipe.prepMinutes, 1, 480, 20),
    completedStepIndices: [] as number[],
    inventoryUpdated: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', uid, 'cookingSessions', sessionId), record);
    return {
      ...record,
      id: sessionId,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCookingSessionStepsDoc(
  uid: string,
  session: NutriCookingSession,
  completedStepIndices: number[]
): Promise<NutriCookingSession> {
  const path = `users/${uid}/cookingSessions/${session.id}`;
  const cleanSteps = Array.from(
    new Set(
      completedStepIndices
        .map((n) => Math.round(Number(n)))
        .filter((n) => Number.isFinite(n) && n >= 0)
    )
  ).slice(0, 30);

  try {
    await updateDoc(doc(db, 'users', uid, 'cookingSessions', session.id), {
      completedStepIndices: cleanSteps,
      updatedAt: serverTimestamp(),
    });
    return {
      ...session,
      completedStepIndices: cleanSteps,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function finishCookingSessionDoc(
  uid: string,
  session: NutriCookingSession,
  status: 'completed' | 'cancelled',
  completedStepIndices: number[],
  inventoryUpdated: boolean
): Promise<NutriCookingSession> {
  const path = `users/${uid}/cookingSessions/${session.id}`;
  const cleanSteps = Array.from(
    new Set(
      completedStepIndices
        .map((n) => Math.round(Number(n)))
        .filter((n) => Number.isFinite(n) && n >= 0)
    )
  ).slice(0, 30);

  try {
    await updateDoc(doc(db, 'users', uid, 'cookingSessions', session.id), {
      status,
      completedStepIndices: cleanSteps,
      inventoryUpdated: Boolean(inventoryUpdated),
      updatedAt: serverTimestamp(),
    });
    return {
      ...session,
      status,
      completedStepIndices: cleanSteps,
      inventoryUpdated: Boolean(inventoryUpdated),
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// =========================================================================
// 5. Personal Nutrition Profile (/users/{userId}/nutrition/profile)
// =========================================================================

export async function saveNutritionProfileDoc(
  uid: string,
  exists: boolean,
  input: Omit<NutriNutritionProfile, 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<NutriNutritionProfile> {
  const path = `users/${uid}/nutrition/profile`;
  const ref = doc(db, 'users', uid, 'nutrition', 'profile');
  const nowIso = new Date().toISOString();

  if (input.age !== undefined) {
    const ageCheck = validateAgeInput(input.age);
    if (ageCheck.error) {
      throw new Error(ageCheck.error);
    }
  }
  const cleanAge =
    input.age !== undefined ? validateAgeInput(input.age).age : undefined;

  const clean = {
    enabled: Boolean(input.enabled),
    allergies: clampStringList(input.allergies, 25, 60),
    intolerances: clampStringList(input.intolerances, 25, 60),
    dietaryPreferences: clampStringList(input.dietaryPreferences, 15, 60),
    medicalConditions: clampStringList(input.medicalConditions, 20, 60),
    customRestrictions: clampStringList(input.customRestrictions, 20, 80),
    healthcareGuidanceNote: clampString(input.healthcareGuidanceNote, 500, ''),
    proteinTargetGrams: clampInt(input.proteinTargetGrams, 10, 400, 75),
    fiberTargetGrams: clampInt(input.fiberTargetGrams, 5, 120, 28),
    maxCaloriesPerServing: clampInt(
      input.maxCaloriesPerServing ??
        THRESHOLD_BOUNDS.maxCaloriesPerServing.default,
      THRESHOLD_BOUNDS.maxCaloriesPerServing.min,
      THRESHOLD_BOUNDS.maxCaloriesPerServing.max,
      THRESHOLD_BOUNDS.maxCaloriesPerServing.default
    ),
    maxSugarGrams: clampInt(
      input.maxSugarGrams ?? THRESHOLD_BOUNDS.maxSugarGrams.default,
      THRESHOLD_BOUNDS.maxSugarGrams.min,
      THRESHOLD_BOUNDS.maxSugarGrams.max,
      THRESHOLD_BOUNDS.maxSugarGrams.default
    ),
    maxCarbsGrams: clampInt(
      input.maxCarbsGrams ?? THRESHOLD_BOUNDS.maxCarbsGrams.default,
      THRESHOLD_BOUNDS.maxCarbsGrams.min,
      THRESHOLD_BOUNDS.maxCarbsGrams.max,
      THRESHOLD_BOUNDS.maxCarbsGrams.default
    ),
    maxSodiumMg: clampInt(
      input.maxSodiumMg ?? THRESHOLD_BOUNDS.maxSodiumMg.default,
      THRESHOLD_BOUNDS.maxSodiumMg.min,
      THRESHOLD_BOUNDS.maxSodiumMg.max,
      THRESHOLD_BOUNDS.maxSodiumMg.default
    ),
    maxSaturatedFatGrams: clampInt(
      input.maxSaturatedFatGrams ?? THRESHOLD_BOUNDS.maxSaturatedFatGrams.default,
      THRESHOLD_BOUNDS.maxSaturatedFatGrams.min,
      THRESHOLD_BOUNDS.maxSaturatedFatGrams.max,
      THRESHOLD_BOUNDS.maxSaturatedFatGrams.default
    ),
    minConfidenceThreshold: clampInt(
      input.minConfidenceThreshold ??
        THRESHOLD_BOUNDS.minConfidenceThreshold.default,
      THRESHOLD_BOUNDS.minConfidenceThreshold.min,
      THRESHOLD_BOUNDS.minConfidenceThreshold.max,
      THRESHOLD_BOUNDS.minConfidenceThreshold.default
    ),
    minRecipeMatchScore: clampInt(
      input.minRecipeMatchScore ?? THRESHOLD_BOUNDS.minRecipeMatchScore.default,
      THRESHOLD_BOUNDS.minRecipeMatchScore.min,
      THRESHOLD_BOUNDS.minRecipeMatchScore.max,
      THRESHOLD_BOUNDS.minRecipeMatchScore.default
    ),
  };

  try {
    if (!exists) {
      await setDoc(ref, {
        ownerId: uid,
        ...clean,
        ...(cleanAge !== undefined ? { age: cleanAge } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...clean,
        age: cleanAge !== undefined ? cleanAge : deleteField(),
        updatedAt: serverTimestamp(),
      });
    }
    return {
      ownerId: uid,
      ...clean,
      ...(cleanAge !== undefined ? { age: cleanAge } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(
      error,
      exists ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

export async function deleteNutritionProfileDoc(uid: string): Promise<void> {
  const path = `users/${uid}/nutrition/profile`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'nutrition', 'profile'));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// =========================================================================
// 6. Clear Account Data (Food Items, Scans, Recipes, Sessions, Nutrition)
// =========================================================================

export async function clearAllUserFirestoreData(uid: string): Promise<void> {
  const basePath = `users/${uid}`;
  try {
    const itemsSnap = await getDocs(
      query(
        collection(db, 'users', uid, 'foodItems'),
        where('ownerId', '==', uid),
        limit(50)
      )
    );
    for (const itemDoc of itemsSnap.docs) {
      await deleteFoodItemAndScans(uid, itemDoc.id);
    }

    const recipesSnap = await getDocs(
      query(
        collection(db, 'users', uid, 'recipes'),
        where('ownerId', '==', uid),
        limit(50)
      )
    );
    const sessionsSnap = await getDocs(
      query(
        collection(db, 'users', uid, 'cookingSessions'),
        where('ownerId', '==', uid),
        limit(50)
      )
    );

    const batch = writeBatch(db);
    recipesSnap.docs.forEach((d) => batch.delete(d.ref));
    sessionsSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'users', uid, 'nutrition', 'profile'));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, basePath);
  }
}

export async function deleteEntireUserFirestoreAccount(
  uid: string
): Promise<void> {
  await clearAllUserFirestoreData(uid);
  const basePath = `users/${uid}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', uid, 'private', 'account'));
    batch.delete(doc(db, 'users', uid));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, basePath);
  }
}

