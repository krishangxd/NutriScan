'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  auth,
  googleAuthProvider,
  testFirestoreConnection,
} from '@/src/lib/firebase';
import {
  bootstrapUserDocuments,
  clearAllUserFirestoreData,
  completeUserOnboarding,
  createManualFoodItem,
  defaultNutritionProfile,
  deleteEntireUserFirestoreAccount,
  deleteFoodItemAndScans,
  deleteNutritionProfileDoc,
  deleteSavedRecipe,
  finishCookingSessionDoc,
  listCookingSessions,
  listFoodItems,
  listSavedRecipes,
  saveGeneratedRecipe,
  saveNutritionProfileDoc,
  saveScannedFoodAndAssessment,
  startCookingSessionDoc,
  toggleRecipeFavorite,
  updateCookingSessionStepsDoc,
  updateFoodItemConsumptionStatus,
  updateFoodItemMetadata,
  updateRecipeIngredients,
  updateUserAccountSettings,
} from '@/src/lib/firestore-repository';
import { localPhotoStorage } from '@/src/lib/photo-storage';
import type {
  AssessedSuitabilityStatus,
  AssessedUncertaintyLevel,
  CompatibilityStatus,
  ConsumptionStatus,
  FoodCategory,
  HealthVerdict,
  NutriCookingSession,
  NutriFoodItem,
  NutriNutritionProfile,
  NutriSavedRecipe,
  NutriScanAssessment,
  NutriUserAccount,
  NutriUserPrivateInfo,
} from '@/src/lib/types';

interface NutriScanContextValue {
  firebaseUser: FirebaseUser | null;
  authLoading: boolean;
  dataLoading: boolean;
  authError: string | null;
  account: NutriUserAccount | null;
  privateInfo: NutriUserPrivateInfo | null;
  nutritionProfile: NutriNutritionProfile | null;
  nutritionDocExists: boolean;
  foodItems: NutriFoodItem[];
  recipes: NutriSavedRecipe[];
  cookingSessions: NutriCookingSession[];
  theme: 'light' | 'dark';
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<boolean>;
  signUpWithEmail: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<boolean>;
  sendPasswordReset: (email: string) => Promise<boolean>;
  signInAsGuest: () => Promise<boolean>;
  clearAuthError: () => void;
  signOutUser: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  completeOnboarding: (displayName?: string) => Promise<void>;
  updateSettings: (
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
  ) => Promise<void>;
  toggleTheme: () => Promise<void>;
  addManualFood: (input: {
    name: string;
    category: FoodCategory;
    quantityAmount: number;
    quantityUnit: string;
    purchaseDate?: string;
    openingDate?: string;
    storageLocation: string;
    storageConditions?: string;
  }) => Promise<NutriFoodItem>;
  saveScanAssessment: (input: {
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
  }) => Promise<{ foodItem: NutriFoodItem; scan: NutriScanAssessment }>;
  editFoodItem: (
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
  ) => Promise<NutriFoodItem>;
  setFoodItemStatus: (
    item: NutriFoodItem,
    status: ConsumptionStatus,
    quantityAmount?: number
  ) => Promise<NutriFoodItem>;
  removeFoodItem: (item: NutriFoodItem) => Promise<void>;
  saveGeneratedRecipesBatch: (
    items: Array<{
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
    }>
  ) => Promise<NutriSavedRecipe[]>;
  toggleFavoriteRecipe: (recipe: NutriSavedRecipe) => Promise<NutriSavedRecipe>;
  patchRecipeIngredients: (
    recipe: NutriSavedRecipe,
    patch: {
      availableIngredients: string[];
      missingIngredients: string[];
      allergyWarnings: string[];
      compatibilityStatus: CompatibilityStatus;
    }
  ) => Promise<NutriSavedRecipe>;
  removeRecipe: (recipeId: string) => Promise<void>;
  startCooking: (recipe: NutriSavedRecipe) => Promise<NutriCookingSession>;
  updateCookingSteps: (
    session: NutriCookingSession,
    completedStepIndices: number[]
  ) => Promise<NutriCookingSession>;
  finishCooking: (
    session: NutriCookingSession,
    status: 'completed' | 'cancelled',
    completedStepIndices: number[],
    inventoryUpdated: boolean
  ) => Promise<NutriCookingSession>;
  saveNutritionProfile: (
    input: Omit<NutriNutritionProfile, 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<NutriNutritionProfile>;
  removeNutritionProfile: () => Promise<void>;
  clearAccountData: () => Promise<void>;
  deleteAccountPermanently: () => Promise<{ authAccountDeleted: boolean }>;
}

const THEME_STORAGE_KEY = 'nutriscan_theme';
const themeListeners = new Set<() => void>();

function readStoredTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light';
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark'
      ? 'dark'
      : 'light';
  } catch {
    return 'light';
  }
}

function writeStoredTheme(next: 'light' | 'dark') {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Ignore storage access errors
  }
  themeListeners.forEach((listener) => listener());
}

function subscribeThemeStore(callback: () => void) {
  themeListeners.add(callback);
  const onStorage = (e: StorageEvent) => {
    if (e.key === THEME_STORAGE_KEY) callback();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    themeListeners.delete(callback);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

const NutriScanContext = createContext<NutriScanContextValue | null>(null);

export function NutriScanProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [dataLoading, setDataLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [account, setAccount] = useState<NutriUserAccount | null>(null);
  const [privateInfo, setPrivateInfo] = useState<NutriUserPrivateInfo | null>(
    null
  );
  const [nutritionProfile, setNutritionProfile] =
    useState<NutriNutritionProfile | null>(null);
  const [nutritionDocExists, setNutritionDocExists] = useState(false);
  const [foodItems, setFoodItems] = useState<NutriFoodItem[]>([]);
  const [recipes, setRecipes] = useState<NutriSavedRecipe[]>([]);
  const [cookingSessions, setCookingSessions] = useState<NutriCookingSession[]>(
    []
  );

  const localTheme = useSyncExternalStore<'light' | 'dark'>(
    subscribeThemeStore,
    readStoredTheme,
    () => 'light'
  );

  const theme: 'light' | 'dark' =
    account?.themePreference ?? localTheme;

  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  const hydrateWorkspace = useCallback(async (fbUser: FirebaseUser) => {
    setDataLoading(true);
    setAuthError(null);
    try {
      const bootstrapped = await bootstrapUserDocuments(fbUser);
      setAccount(bootstrapped.account);
      setPrivateInfo(bootstrapped.privateInfo);
      setNutritionProfile(bootstrapped.nutritionProfile);
      setNutritionDocExists(bootstrapped.nutritionDocExists);

      const [itemsList, recipesList, sessionsList] = await Promise.all([
        listFoodItems(fbUser.uid),
        listSavedRecipes(fbUser.uid),
        listCookingSessions(fbUser.uid),
      ]);
      setFoodItems(itemsList);
      setRecipes(recipesList);
      setCookingSessions(sessionsList);
    } catch (error) {
      let msg = 'Unable to connect to your NutriScan cloud workspace.';
      if (error instanceof Error) {
        try {
          const parsed = JSON.parse(error.message);
          msg = parsed?.error || error.message;
        } catch {
          msg = error.message;
        }
      }
      setAuthError(msg);
    } finally {
      setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseUser(fbUser);
      setAuthLoading(false);

      if (fbUser) {
        void hydrateWorkspace(fbUser);
      } else {
        setAccount(null);
        setPrivateInfo(null);
        setNutritionProfile(null);
        setNutritionDocExists(false);
        setFoodItems([]);
        setRecipes([]);
        setCookingSessions([]);
        setDataLoading(false);
      }
    });

    return () => unsubscribe();
  }, [hydrateWorkspace]);

  const formatFirebaseAuthError = (error: unknown, fallback: string): string => {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';

    switch (code) {
      case 'auth/popup-closed-by-user':
        return 'Sign-in popup was closed before completing authentication.';
      case 'auth/popup-blocked':
        return 'Your browser blocked the sign-in popup. Please allow popups for this site and try again.';
      case 'auth/invalid-email':
        return 'Please enter a valid email address.';
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        return 'Incorrect email or password. Please check your details and try again.';
      case 'auth/email-already-in-use':
        return 'An account with this email already exists. Switch to Sign In instead.';
      case 'auth/weak-password':
        return 'Please choose a password with at least 6 characters.';
      case 'auth/too-many-requests':
        return 'Too many attempts. Please wait a moment before trying again.';
      case 'auth/operation-not-allowed':
        return 'This sign-in method is not enabled yet in Firebase Authentication. Enable it in Firebase Console → Authentication → Sign-in method.';
      case 'auth/unauthorized-domain':
        return 'This domain is not yet authorized in Firebase Authentication. Add nutriscan.brainsmiths.in under Firebase Console → Authentication → Settings → Authorized domains.';
      default:
        return error instanceof Error ? error.message : fallback;
    }
  };

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (error) {
      setAuthError(
        formatFirebaseAuthError(error, 'Google Sign-In failed. Please try again.')
      );
    }
  }, []);

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      setAuthError(null);
      try {
        await signInWithEmailAndPassword(auth, email.trim(), password);
        return true;
      } catch (error) {
        setAuthError(
          formatFirebaseAuthError(error, 'Email sign-in failed. Please try again.')
        );
        return false;
      }
    },
    []
  );

  const signUpWithEmail = useCallback(
    async (
      email: string,
      password: string,
      displayName?: string
    ): Promise<boolean> => {
      setAuthError(null);
      try {
        const credential = await createUserWithEmailAndPassword(
          auth,
          email.trim(),
          password
        );
        const cleanName = displayName?.trim();
        if (cleanName) {
          await updateProfile(credential.user, { displayName: cleanName });
        }
        return true;
      } catch (error) {
        setAuthError(
          formatFirebaseAuthError(
            error,
            'Account creation failed. Please try again.'
          )
        );
        return false;
      }
    },
    []
  );

  const sendPasswordReset = useCallback(
    async (email: string): Promise<boolean> => {
      setAuthError(null);
      try {
        await sendPasswordResetEmail(auth, email.trim());
        return true;
      } catch (error) {
        setAuthError(
          formatFirebaseAuthError(
            error,
            'Could not send password reset email. Please try again.'
          )
        );
        return false;
      }
    },
    []
  );

  const signInAsGuest = useCallback(async (): Promise<boolean> => {
    setAuthError(null);
    try {
      await signInAnonymously(auth);
      return true;
    } catch (error) {
      setAuthError(
        formatFirebaseAuthError(
          error,
          'Guest sign-in failed. Please try another option.'
        )
      );
      return false;
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (!firebaseUser) return;
    await hydrateWorkspace(firebaseUser);
  }, [firebaseUser, hydrateWorkspace]);

  const completeOnboarding = useCallback(
    async (displayName?: string) => {
      if (!firebaseUser || !account) return;
      const updated = await completeUserOnboarding(
        firebaseUser.uid,
        account,
        displayName
      );
      setAccount(updated);
    },
    [firebaseUser, account]
  );

  const updateSettings = useCallback(
    async (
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
    ) => {
      if (!firebaseUser || !account) return;
      setAccount((prev) => (prev ? { ...prev, ...patch } : prev));
      const updated = await updateUserAccountSettings(
        firebaseUser.uid,
        account,
        patch
      );
      setAccount(updated);
    },
    [firebaseUser, account]
  );

  const toggleTheme = useCallback(async () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    writeStoredTheme(nextTheme);
    if (firebaseUser && account) {
      await updateSettings({ themePreference: nextTheme });
    }
  }, [theme, firebaseUser, account, updateSettings]);

  const addManualFood = useCallback(
    async (input: {
      name: string;
      category: FoodCategory;
      quantityAmount: number;
      quantityUnit: string;
      purchaseDate?: string;
      openingDate?: string;
      storageLocation: string;
      storageConditions?: string;
    }) => {
      if (!firebaseUser) throw new Error('Please sign in first.');
      const created = await createManualFoodItem(firebaseUser.uid, input);
      setFoodItems((prev) => [created, ...prev]);
      return created;
    },
    [firebaseUser]
  );

  const saveScanAssessment = useCallback(
    async (input: {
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
    }) => {
      if (!firebaseUser) throw new Error('Please sign in first.');
      const res = await saveScannedFoodAndAssessment(firebaseUser.uid, input);
      setFoodItems((prev) => {
        const filtered = prev.filter((i) => i.id !== res.foodItem.id);
        return [res.foodItem, ...filtered];
      });
      return res;
    },
    [firebaseUser]
  );

  const editFoodItem = useCallback(
    async (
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
    ) => {
      if (!firebaseUser) throw new Error('Please sign in first.');
      const updated = await updateFoodItemMetadata(
        firebaseUser.uid,
        item,
        patch
      );
      setFoodItems((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row))
      );
      return updated;
    },
    [firebaseUser]
  );

  const setFoodItemStatus = useCallback(
    async (
      item: NutriFoodItem,
      status: ConsumptionStatus,
      quantityAmount?: number
    ) => {
      if (!firebaseUser) throw new Error('Please sign in first.');
      const updated = await updateFoodItemConsumptionStatus(
        firebaseUser.uid,
        item,
        status,
        quantityAmount
      );
      setFoodItems((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row))
      );
      return updated;
    },
    [firebaseUser]
  );

  const removeFoodItem = useCallback(
    async (item: NutriFoodItem) => {
      if (!firebaseUser) throw new Error('Please sign in first.');
      await deleteFoodItemAndScans(firebaseUser.uid, item.id);
      if (item.photoId) {
        await localPhotoStorage.deletePhoto(item.photoId);
      }
      setFoodItems((prev) => prev.filter((row) => row.id !== item.id));
    },
    [firebaseUser]
  );

  const saveGeneratedRecipesBatch = useCallback(
    async (
      items: Array<{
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
      }>
    ) => {
      if (!firebaseUser) throw new Error('Please sign in first.');
      const created: NutriSavedRecipe[] = [];
      for (const candidate of items) {
        const saved = await saveGeneratedRecipe(firebaseUser.uid, candidate);
        created.push(saved);
      }
      setRecipes((prev) => [...created, ...prev]);
      return created;
    },
    [firebaseUser]
  );

  const toggleFavoriteRecipe = useCallback(
    async (recipe: NutriSavedRecipe) => {
      if (!firebaseUser) throw new Error('Please sign in first.');
      const updated = await toggleRecipeFavorite(firebaseUser.uid, recipe);
      setRecipes((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row))
      );
      return updated;
    },
    [firebaseUser]
  );

  const patchRecipeIngredients = useCallback(
    async (
      recipe: NutriSavedRecipe,
      patch: {
        availableIngredients: string[];
        missingIngredients: string[];
        allergyWarnings: string[];
        compatibilityStatus: CompatibilityStatus;
      }
    ) => {
      if (!firebaseUser) throw new Error('Please sign in first.');
      const updated = await updateRecipeIngredients(
        firebaseUser.uid,
        recipe,
        patch
      );
      setRecipes((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row))
      );
      return updated;
    },
    [firebaseUser]
  );

  const removeRecipe = useCallback(
    async (recipeId: string) => {
      if (!firebaseUser) throw new Error('Please sign in first.');
      await deleteSavedRecipe(firebaseUser.uid, recipeId);
      setRecipes((prev) => prev.filter((row) => row.id !== recipeId));
    },
    [firebaseUser]
  );

  const startCooking = useCallback(
    async (recipe: NutriSavedRecipe) => {
      if (!firebaseUser) throw new Error('Please sign in first.');
      const session = await startCookingSessionDoc(firebaseUser.uid, recipe);
      setCookingSessions((prev) => [session, ...prev]);
      return session;
    },
    [firebaseUser]
  );

  const updateCookingSteps = useCallback(
    async (session: NutriCookingSession, completedStepIndices: number[]) => {
      if (!firebaseUser) throw new Error('Please sign in first.');
      const updated = await updateCookingSessionStepsDoc(
        firebaseUser.uid,
        session,
        completedStepIndices
      );
      setCookingSessions((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row))
      );
      return updated;
    },
    [firebaseUser]
  );

  const finishCooking = useCallback(
    async (
      session: NutriCookingSession,
      status: 'completed' | 'cancelled',
      completedStepIndices: number[],
      inventoryUpdated: boolean
    ) => {
      if (!firebaseUser) throw new Error('Please sign in first.');
      const updated = await finishCookingSessionDoc(
        firebaseUser.uid,
        session,
        status,
        completedStepIndices,
        inventoryUpdated
      );
      setCookingSessions((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row))
      );
      return updated;
    },
    [firebaseUser]
  );

  const saveNutritionProfile = useCallback(
    async (
      input: Omit<NutriNutritionProfile, 'ownerId' | 'createdAt' | 'updatedAt'>
    ) => {
      if (!firebaseUser) throw new Error('Please sign in first.');
      const saved = await saveNutritionProfileDoc(
        firebaseUser.uid,
        nutritionDocExists,
        input
      );
      setNutritionProfile(saved);
      setNutritionDocExists(true);
      return saved;
    },
    [firebaseUser, nutritionDocExists]
  );

  const removeNutritionProfile = useCallback(async () => {
    if (!firebaseUser) throw new Error('Please sign in first.');
    if (nutritionDocExists) {
      await deleteNutritionProfileDoc(firebaseUser.uid);
    }
    setNutritionDocExists(false);
    setNutritionProfile(defaultNutritionProfile(firebaseUser.uid));
  }, [firebaseUser, nutritionDocExists]);

  const clearAccountData = useCallback(async () => {
    if (!firebaseUser) throw new Error('Please sign in first.');
    await clearAllUserFirestoreData(firebaseUser.uid);
    await localPhotoStorage.clearAllPhotos();
    setFoodItems([]);
    setRecipes([]);
    setCookingSessions([]);
    setNutritionDocExists(false);
    setNutritionProfile(defaultNutritionProfile(firebaseUser.uid));
  }, [firebaseUser]);

  const deleteAccountPermanently = useCallback(async (): Promise<{
    authAccountDeleted: boolean;
  }> => {
    if (!firebaseUser) throw new Error('Please sign in first.');
    await deleteEntireUserFirestoreAccount(firebaseUser.uid);
    await localPhotoStorage.clearAllPhotos();

    let authAccountDeleted = false;
    try {
      await deleteUser(firebaseUser);
      authAccountDeleted = true;
    } catch {
      // If Firebase requires recent login for Auth account removal, still sign out after wiping all Firestore data
      await signOut(auth);
    }

    setAccount(null);
    setPrivateInfo(null);
    setFoodItems([]);
    setRecipes([]);
    setCookingSessions([]);
    setNutritionDocExists(false);
    setNutritionProfile(null);
    return { authAccountDeleted };
  }, [firebaseUser]);

  const value = useMemo<NutriScanContextValue>(
    () => ({
      firebaseUser,
      authLoading,
      dataLoading,
      authError,
      account,
      privateInfo,
      nutritionProfile,
      nutritionDocExists,
      foodItems,
      recipes,
      cookingSessions,
      theme,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      sendPasswordReset,
      signInAsGuest,
      clearAuthError,
      signOutUser,
      refreshWorkspace,
      completeOnboarding,
      updateSettings,
      toggleTheme,
      addManualFood,
      saveScanAssessment,
      editFoodItem,
      setFoodItemStatus,
      removeFoodItem,
      saveGeneratedRecipesBatch,
      toggleFavoriteRecipe,
      patchRecipeIngredients,
      removeRecipe,
      startCooking,
      updateCookingSteps,
      finishCooking,
      saveNutritionProfile,
      removeNutritionProfile,
      clearAccountData,
      deleteAccountPermanently,
    }),
    [
      firebaseUser,
      authLoading,
      dataLoading,
      authError,
      account,
      privateInfo,
      nutritionProfile,
      nutritionDocExists,
      foodItems,
      recipes,
      cookingSessions,
      theme,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      sendPasswordReset,
      signInAsGuest,
      clearAuthError,
      signOutUser,
      refreshWorkspace,
      completeOnboarding,
      updateSettings,
      toggleTheme,
      addManualFood,
      saveScanAssessment,
      editFoodItem,
      setFoodItemStatus,
      removeFoodItem,
      saveGeneratedRecipesBatch,
      toggleFavoriteRecipe,
      patchRecipeIngredients,
      removeRecipe,
      startCooking,
      updateCookingSteps,
      finishCooking,
      saveNutritionProfile,
      removeNutritionProfile,
      clearAccountData,
      deleteAccountPermanently,
    ]
  );

  return (
    <NutriScanContext.Provider value={value}>
      {children}
    </NutriScanContext.Provider>
  );
}

export function useNutriScan() {
  const ctx = useContext(NutriScanContext);
  if (!ctx) {
    throw new Error('useNutriScan must be used inside NutriScanProvider');
  }
  return ctx;
}
