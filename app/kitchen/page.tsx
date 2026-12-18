'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Heart,
  HeartPulse,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ConfirmModal } from '@/components/ConfirmModal';
import { useNutriScan } from '@/components/NutriScanProvider';
import { postAiJson } from '@/src/lib/api-client';
import {
  THRESHOLD_BOUNDS,
  computeWeightedRecipeMatch,
  evaluateNutrientThresholds,
  getAgeNutritionBracket,
  normalizeThresholds,
  passesKitchenThresholds,
} from '@/src/lib/nutrition-thresholds';
import type { CompatibilityStatus, NutriSavedRecipe } from '@/src/lib/types';

interface RecommendApiRecipe {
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

type MealTypeOption = 'any' | 'breakfast' | 'lunch' | 'dinner' | 'snack';
type SortOption = 'match' | 'prep' | 'calories' | 'protein';

const MEAL_TYPE_OPTIONS: Array<{ value: MealTypeOption; label: string }> = [
  { value: 'any', label: 'Any' },
  { value: 'breakfast', label: 'Breakfast' },
  { value: 'lunch', label: 'Lunch' },
  { value: 'dinner', label: 'Dinner' },
  { value: 'snack', label: 'Snack' },
];

export default function SmartKitchenPage() {
  const {
    foodItems,
    recipes,
    nutritionProfile,
    saveGeneratedRecipesBatch,
    toggleFavoriteRecipe,
    removeRecipe,
  } = useNutriScan();

  const [healthPriority, setHealthPriority] = useState(75);
  const [tastePriority, setTastePriority] = useState(75);
  const [cookWithWhatIHave, setCookWithWhatIHave] = useState(true);
  const [mealType, setMealType] = useState<MealTypeOption>('any');
  const [excludedInventoryIds, setExcludedInventoryIds] = useState<string[]>(
    []
  );
  const [extraIngredientInput, setExtraIngredientInput] = useState('');
  const [extraIngredients, setExtraIngredients] = useState<string[]>([]);

  const [minMatchOverride, setMinMatchOverride] = useState<number | null>(null);
  const [maxPrepMinutes, setMaxPrepMinutes] = useState<number | null>(null);
  const [enforceCapsOverride, setEnforceCapsOverride] = useState<
    boolean | null
  >(null);

  const [tab, setTab] = useState<'all' | 'favorites'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('match');

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [thresholdBlockError, setThresholdBlockError] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [recipeToDelete, setRecipeToDelete] = useState<NutriSavedRecipe | null>(
    null
  );
  const [deletingRecipe, setDeletingRecipe] = useState(false);

  const activeThresholds = useMemo(
    () => normalizeThresholds(nutritionProfile),
    [nutritionProfile]
  );
  const minMatchScore = minMatchOverride ?? activeThresholds.minRecipeMatchScore;
  const enforceNutritionCaps =
    enforceCapsOverride ?? Boolean(nutritionProfile?.enabled);

  const activeItems = useMemo(
    () => foodItems.filter((i) => i.consumptionStatus === 'active'),
    [foodItems]
  );

  // Strictly waste-aware safety gate: ONLY independently assessed suitable_for_use items
  const suitableItems = useMemo(
    () => activeItems.filter((i) => i.latestSuitability === 'suitable_for_use'),
    [activeItems]
  );

  const selectedSuitableItems = useMemo(
    () => suitableItems.filter((i) => !excludedInventoryIds.includes(i.id)),
    [suitableItems, excludedInventoryIds]
  );

  const excludedCount = activeItems.length - suitableItems.length;

  const hasUserAge = nutritionProfile?.age !== undefined;

  const hasActiveConstraints = Boolean(
    hasUserAge ||
      (nutritionProfile?.enabled &&
        (nutritionProfile.allergies.length > 0 ||
          nutritionProfile.intolerances.length > 0 ||
          nutritionProfile.dietaryPreferences.length > 0 ||
          nutritionProfile.medicalConditions.length > 0 ||
          nutritionProfile.customRestrictions.length > 0))
  );

  const favoriteCount = useMemo(
    () => recipes.filter((r) => r.isFavorite).length,
    [recipes]
  );

  const displayedRecipes = useMemo(() => {
    const base =
      tab === 'favorites' ? recipes.filter((r) => r.isFavorite) : recipes;
    const cleanSearch = searchQuery.trim().toLowerCase();

    return base
      .filter((recipe) =>
        passesKitchenThresholds(recipe, {
          minMatchScore,
          maxPrepMinutes,
          enforceNutritionCaps,
          thresholds: activeThresholds,
          healthPriority,
          tastePriority,
        })
      )
      .filter((recipe) => {
        if (!cleanSearch) return true;
        const haystack = [
          recipe.title,
          recipe.nutritionExplanation,
          ...recipe.availableIngredients,
          ...recipe.missingIngredients,
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(cleanSearch);
      })
      .sort((a, b) => {
        if (sortBy === 'prep') return a.prepMinutes - b.prepMinutes;
        if (sortBy === 'calories') return a.calories - b.calories;
        if (sortBy === 'protein') return b.proteinGrams - a.proteinGrams;
        const scoreA = computeWeightedRecipeMatch(
          a.healthMatchScore,
          a.tasteMatchScore,
          healthPriority,
          tastePriority
        );
        const scoreB = computeWeightedRecipeMatch(
          b.healthMatchScore,
          b.tasteMatchScore,
          healthPriority,
          tastePriority
        );
        return scoreB - scoreA;
      });
  }, [
    recipes,
    tab,
    searchQuery,
    sortBy,
    healthPriority,
    tastePriority,
    minMatchScore,
    maxPrepMinutes,
    enforceNutritionCaps,
    activeThresholds,
  ]);

  const hiddenByThresholdCount = useMemo(() => {
    const base =
      tab === 'favorites' ? recipes.filter((r) => r.isFavorite) : recipes;
    const afterThreshold = base.filter((recipe) =>
      passesKitchenThresholds(recipe, {
        minMatchScore,
        maxPrepMinutes,
        enforceNutritionCaps,
        thresholds: activeThresholds,
        healthPriority,
        tastePriority,
      })
    );
    return Math.max(0, base.length - afterThreshold.length);
  }, [
    recipes,
    tab,
    minMatchScore,
    maxPrepMinutes,
    enforceNutritionCaps,
    activeThresholds,
    healthPriority,
    tastePriority,
  ]);

  const toggleInventoryItem = (itemId: string) => {
    setExcludedInventoryIds((prev) =>
      prev.includes(itemId)
        ? prev.filter((id) => id !== itemId)
        : [...prev, itemId]
    );
  };

  const handleAddExtraIngredients = () => {
    const parts = extraIngredientInput
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    if (parts.length === 0) return;

    setExtraIngredients((prev) => {
      const next = [...prev];
      for (const p of parts) {
        if (
          next.length < 20 &&
          !next.some((existing) => existing.toLowerCase() === p.toLowerCase())
        ) {
          next.push(p.slice(0, 80));
        }
      }
      return next;
    });
    setExtraIngredientInput('');
  };

  const handleResetKitchenFilters = () => {
    setMinMatchOverride(THRESHOLD_BOUNDS.minRecipeMatchScore.min);
    setMaxPrepMinutes(null);
    setEnforceCapsOverride(false);
    setSearchQuery('');
    setThresholdBlockError(false);
    setError(null);
  };

  const handleFindRecipes = async () => {
    setGenerating(true);
    setError(null);
    setThresholdBlockError(false);
    setSuccessMsg(null);
    try {
      const payload = {
        inventory: selectedSuitableItems.map((i) => ({
          id: i.id,
          name: i.name,
          category: i.category,
          quantityAmount: i.quantityAmount,
          quantityUnit: i.quantityUnit,
          latestFreshnessLabel:
            i.latestFreshnessWindow || 'Suitable for use',
          latestSuitability: i.latestSuitability,
        })),
        extraIngredients,
        mealType,
        healthPriority,
        tastePriority,
        cookWithWhatIHave,
        count: 3,
        thresholds: {
          ...activeThresholds,
          minMatchScore,
          maxPrepMinutes,
          enforceNutritionCaps,
        },
        nutritionProfile: nutritionProfile
          ? {
              enabled: nutritionProfile.enabled,
              ...(nutritionProfile.age !== undefined
                ? { age: nutritionProfile.age }
                : {}),
              allergies: nutritionProfile.allergies,
              intolerances: nutritionProfile.intolerances,
              dietaryPreferences: nutritionProfile.dietaryPreferences,
              medicalConditions: nutritionProfile.medicalConditions,
              customRestrictions: nutritionProfile.customRestrictions,
              healthcareGuidanceNote: nutritionProfile.healthcareGuidanceNote,
              proteinTargetGrams: nutritionProfile.proteinTargetGrams,
              fiberTargetGrams: nutritionProfile.fiberTargetGrams,
              ...activeThresholds,
            }
          : undefined,
      };

      const res = await postAiJson<{
        recipes: RecommendApiRecipe[];
        rejectedBySafetyCount?: number;
        rejectedByThresholdCount?: number;
      }>('/api/recipes/recommend', payload);

      if (!res.recipes || res.recipes.length === 0) {
        const threshCount = res.rejectedByThresholdCount ?? 0;
        const safetyCount = res.rejectedBySafetyCount ?? 0;
        setThresholdBlockError(threshCount > 0);
        if (threshCount > 0 && safetyCount === 0) {
          setError(
            `${threshCount} safe recipe candidate${threshCount === 1 ? ' was' : 's were'} filtered out by your ${minMatchScore}% match threshold${maxPrepMinutes ? `, ${maxPrepMinutes}m prep cap,` : ''} or strict nutrition caps. Lower the Match Threshold slider or reset filters.`
          );
        } else if (threshCount > 0 && safetyCount > 0) {
          setError(
            `No recipes passed both your dietary/medical safety rules (${safetyCount} blocked) and kitchen threshold filters (${threshCount} filtered). Lower your Match Threshold or adjust preferences.`
          );
        } else {
          setError(
            'No safe matching recipes passed your dietary preferences, allergens, and medical condition filters. Try adjusting your ingredients or priorities.'
          );
        }
        return;
      }

      await saveGeneratedRecipesBatch(res.recipes);
      setTab('all');
      setSearchQuery('');
      setSuccessMsg(
        `Added ${res.recipes.length} ${mealType === 'any' ? '' : `${mealType} `}recipe${res.recipes.length === 1 ? '' : 's'} matched to your >=${minMatchScore}% threshold and nutrition profile.`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not generate recipes right now.'
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleConfirmDeleteRecipe = async () => {
    if (!recipeToDelete) return;
    setDeletingRecipe(true);
    try {
      await removeRecipe(recipeToDelete.id);
      setRecipeToDelete(null);
    } finally {
      setDeletingRecipe(false);
    }
  };

  const totalOnHandSelected =
    selectedSuitableItems.length + extraIngredients.length;

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Header */}
        <header className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-light-outline-variant/40 dark:border-dark-outline-variant/40">
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-medium text-light-secondary dark:text-dark-secondary">
              Preference &amp; Condition-Matched Cooking
            </p>
            <h1 className="font-headline text-3xl font-bold tracking-tight">
              Smart Kitchen
            </h1>
            <p className="text-xs sm:text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Recipes are strictly screened against your dietary preferences,
              allergens, medical conditions, and nutrition limits.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums shrink-0">
            <span>{selectedSuitableItems.length} pantry ready</span>
            <span aria-hidden="true">·</span>
            <span>{recipes.length} saved</span>
            <span aria-hidden="true">·</span>
            <span>{favoriteCount} favorites</span>
          </div>
        </header>

        {/* Active Preferences & Medical Condition Filter Bar */}
        <section className="rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <HeartPulse className="w-4 h-4 text-light-primary dark:text-dark-primary shrink-0 mt-0.5" />
            <div className="text-xs space-y-1 min-w-0">
              <p className="font-semibold">
                {hasActiveConstraints
                  ? 'Strict Preference & Medical Filtering Active'
                  : 'No dietary or medical filters set yet'}
              </p>
              {hasActiveConstraints && nutritionProfile ? (
                <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                  {[
                    nutritionProfile.age !== undefined
                      ? `Age: ${nutritionProfile.age} (${getAgeNutritionBracket(nutritionProfile.age).label})`
                      : '',
                    nutritionProfile.enabled &&
                    nutritionProfile.medicalConditions.length > 0
                      ? `Conditions: ${nutritionProfile.medicalConditions.join(', ')}`
                      : '',
                    nutritionProfile.enabled &&
                    nutritionProfile.dietaryPreferences.length > 0
                      ? `Preferences: ${nutritionProfile.dietaryPreferences.join(', ')}`
                      : '',
                    nutritionProfile.enabled &&
                    nutritionProfile.allergies.length > 0
                      ? `Excluding: ${nutritionProfile.allergies.join(', ')}`
                      : '',
                    nutritionProfile.enabled &&
                    nutritionProfile.intolerances.length > 0
                      ? `Intolerances: ${nutritionProfile.intolerances.join(', ')}`
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              ) : (
                <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Add your dietary preferences, allergies, or medical conditions
                  so Smart Kitchen only prescribes meals suited to you.
                </p>
              )}
            </div>
          </div>
          <Link
            href="/nutrition"
            className="min-h-[38px] px-3.5 py-2 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant text-xs font-semibold hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition text-center whitespace-nowrap shrink-0"
          >
            {hasActiveConstraints ? 'Edit Filters' : 'Set Preferences & Conditions'}
          </Link>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Ingredients, Meal Focus & Priorities */}
          <div className="lg:col-span-5 space-y-4 min-w-0">
            {/* On-Hand Pantry & Quick Ingredients Card */}
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">Ingredients to Use</h2>
                  <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Pick suitable pantry items or type extra ingredients on hand.
                  </p>
                </div>
                {suitableItems.length > 0 ? (
                  <div className="flex items-center gap-2 text-xs font-medium shrink-0">
                    <button
                      type="button"
                      onClick={() => setExcludedInventoryIds([])}
                      className="text-light-primary dark:text-dark-primary hover:underline cursor-pointer"
                    >
                      All
                    </button>
                    <span
                      aria-hidden="true"
                      className="text-light-outline-variant dark:text-dark-outline-variant"
                    >
                      /
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setExcludedInventoryIds(suitableItems.map((i) => i.id))
                      }
                      className="text-light-on-surface-variant dark:text-dark-on-surface-variant hover:underline cursor-pointer"
                    >
                      None
                    </button>
                  </div>
                ) : null}
              </div>

              {suitableItems.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {suitableItems.map((item) => {
                    const selected = !excludedInventoryIds.includes(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => toggleInventoryItem(item.id)}
                        aria-pressed={selected}
                        className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition cursor-pointer ${
                          selected
                            ? 'bg-light-primary/10 dark:bg-dark-primary/15 border-light-primary/40 dark:border-dark-primary/40 text-light-primary dark:text-dark-primary'
                            : 'bg-light-surface-container-low dark:bg-dark-surface-container border-light-outline-variant/40 dark:border-dark-outline-variant/40 text-light-on-surface-variant dark:text-dark-on-surface-variant opacity-75'
                        }`}
                      >
                        {selected ? <Check className="w-3 h-3 shrink-0" /> : null}
                        <span className="truncate max-w-[160px]">{item.name}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant flex items-center justify-between gap-2">
                  <span>No verified suitable pantry items yet.</span>
                  <Link
                    href="/scanner"
                    className="font-semibold text-light-primary dark:text-dark-primary hover:underline whitespace-nowrap shrink-0"
                  >
                    Scan Food
                  </Link>
                </div>
              )}

              {/* Quick Extra Ingredients Entry */}
              <div className="space-y-2 pt-2 border-t border-light-outline-variant/35 dark:border-dark-outline-variant/35">
                <label
                  htmlFor="extra-ingredient-input"
                  className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant block"
                >
                  Add Extra Ingredients on Hand
                </label>
                <div className="flex gap-2">
                  <input
                    id="extra-ingredient-input"
                    type="text"
                    value={extraIngredientInput}
                    onChange={(e) => setExtraIngredientInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddExtraIngredients();
                      }
                    }}
                    placeholder="e.g. paneer, tomato, spinach"
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container text-xs focus:outline-none focus:ring-2 focus:ring-light-primary/40"
                  />
                  <button
                    type="button"
                    onClick={handleAddExtraIngredients}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant text-xs font-semibold inline-flex items-center gap-1 hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>
                {extraIngredients.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {extraIngredients.map((extra) => (
                      <button
                        key={extra}
                        type="button"
                        onClick={() =>
                          setExtraIngredients((prev) =>
                            prev.filter((item) => item !== extra)
                          )
                        }
                        aria-label={`Remove ${extra}`}
                        className="min-h-[28px] px-2.5 py-1 rounded-lg bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container text-xs font-medium inline-flex items-center gap-1 cursor-pointer hover:opacity-85"
                      >
                        <span>{extra}</span>
                        <X className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            </section>

            {/* Priorities, Meal Style & Threshold Controls */}
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 sm:p-6 space-y-5">
              {/* Meal Style Selector */}
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Meal Style
                </span>
                <div className="flex flex-wrap sm:grid sm:grid-cols-5 gap-1 p-1 rounded-xl bg-light-surface-container dark:bg-dark-surface-container">
                  {MEAL_TYPE_OPTIONS.map((opt) => {
                    const active = mealType === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setMealType(opt.value)}
                        className={`flex-1 min-w-[72px] sm:min-w-0 min-h-[34px] px-2 sm:px-1 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-primary dark:text-dark-primary shadow-xs'
                            : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Independent Health Priority Slider */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="health-slider"
                    className="text-sm font-semibold"
                  >
                    Health Priority
                  </label>
                  <span className="font-mono text-xs font-semibold text-light-primary dark:text-dark-primary tabular-nums">
                    {healthPriority} / 100
                  </span>
                </div>
                <input
                  id="health-slider"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={healthPriority}
                  onChange={(e) => setHealthPriority(Number(e.target.value))}
                  className="w-full h-2 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high accent-light-primary dark:accent-dark-primary cursor-pointer"
                />
                <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Whole ingredients, balanced protein, fiber, and mindful fats.
                </p>
              </div>

              {/* Independent Taste Priority Slider */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="taste-slider"
                    className="text-sm font-semibold"
                  >
                    Taste Priority
                  </label>
                  <span className="font-mono text-xs font-semibold text-light-primary dark:text-dark-primary tabular-nums">
                    {tastePriority} / 100
                  </span>
                </div>
                <input
                  id="taste-slider"
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={tastePriority}
                  onChange={(e) => setTastePriority(Number(e.target.value))}
                  className="w-full h-2 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high accent-light-primary dark:accent-dark-primary cursor-pointer"
                />
                <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Aromatics, seasoning depth, and satisfying textures.
                </p>
              </div>

              {/* Minimum Match Threshold Slider */}
              <div className="space-y-2 pt-2 border-t border-light-outline-variant/35 dark:border-dark-outline-variant/35">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="match-threshold-slider"
                    className="text-sm font-semibold inline-flex items-center gap-1.5"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary" />
                    <span>Min Match Threshold</span>
                  </label>
                  <span className="font-mono text-xs font-semibold text-light-primary dark:text-dark-primary tabular-nums">
                    &ge; {minMatchScore}%
                  </span>
                </div>
                <input
                  id="match-threshold-slider"
                  type="range"
                  min={THRESHOLD_BOUNDS.minRecipeMatchScore.min}
                  max={THRESHOLD_BOUNDS.minRecipeMatchScore.max}
                  step={5}
                  value={minMatchScore}
                  onChange={(e) => setMinMatchOverride(Number(e.target.value))}
                  className="w-full h-2 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high accent-light-primary dark:accent-dark-primary cursor-pointer"
                />
                <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Only show &amp; keep recipes scoring at least {minMatchScore}%
                  combined Health/Taste match.
                </p>
              </div>

              {/* Max Prep Time */}
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Max Prep Time
                </span>
                <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-light-surface-container dark:bg-dark-surface-container">
                  {[
                    { label: 'Any', value: null },
                    { label: '15m', value: 15 },
                    { label: '30m', value: 30 },
                    { label: '45m', value: 45 },
                    { label: '60m', value: 60 },
                  ].map((opt) => {
                    const active = maxPrepMinutes === opt.value;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => setMaxPrepMinutes(opt.value)}
                        className={`min-h-[34px] rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-primary dark:text-dark-primary shadow-xs'
                            : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Cook With What I Have & Nutrition Caps */}
              <div className="space-y-2.5">
                <label className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container cursor-pointer">
                  <div>
                    <p className="text-sm font-semibold">Cook With What I Have</p>
                    <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {totalOnHandSelected > 0
                        ? `Focus strictly on your ${totalOnHandSelected} selected on-hand item${totalOnHandSelected === 1 ? '' : 's'} + basic staples`
                        : 'Use common everyday home staples'}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={cookWithWhatIHave}
                    onChange={(e) => setCookWithWhatIHave(e.target.checked)}
                    className="w-4 h-4 accent-light-primary dark:accent-dark-primary cursor-pointer shrink-0"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container cursor-pointer">
                  <div>
                    <p className="text-sm font-semibold">
                      Enforce Nutrition Thresholds
                    </p>
                    <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                      &le; {activeThresholds.maxCaloriesPerServing} kcal ·{' '}
                      {activeThresholds.maxSugarGrams}g sugar ·{' '}
                      {activeThresholds.maxSodiumMg}mg Na
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={enforceNutritionCaps}
                    onChange={(e) => setEnforceCapsOverride(e.target.checked)}
                    className="w-4 h-4 accent-light-primary dark:accent-dark-primary cursor-pointer shrink-0"
                  />
                </label>
              </div>

              <button
                type="button"
                disabled={generating}
                onClick={() => void handleFindRecipes()}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm inline-flex items-center justify-center gap-2 hover:opacity-95 transition disabled:opacity-55 cursor-pointer"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Finding Compatible Recipes...</span>
                  </>
                ) : (
                  <>
                    <ChefHat className="w-4 h-4" />
                    <span>Find Compatible Recipes</span>
                  </>
                )}
              </button>

              {error ? (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-light-error-container/75 dark:bg-dark-error-container/75 text-light-on-error-container dark:text-dark-on-error-container text-xs space-y-2"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                  {thresholdBlockError ? (
                    <button
                      type="button"
                      onClick={handleResetKitchenFilters}
                      className="font-semibold underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset kitchen thresholds</span>
                    </button>
                  ) : null}
                </div>
              ) : null}

              {successMsg ? (
                <div
                  role="status"
                  className="p-3.5 rounded-xl bg-success/12 border border-success/30 text-success text-xs flex items-start gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{successMsg}</span>
                </div>
              ) : null}
            </section>

            {/* Safety Gate Transparency */}
            <div className="rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/40 dark:border-dark-outline-variant/40 p-4 space-y-2 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <div className="flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-success shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="leading-relaxed">
                    <strong>Suitability gate:</strong> Only active items scanned
                    as <strong>Suitable for use</strong> are automatically passed
                    to Smart Kitchen.
                    {excludedCount > 0
                      ? ` ${excludedCount} active item${excludedCount === 1 ? ' is' : 's are'} excluded until assessed as suitable.`
                      : ''}
                  </p>
                  {excludedCount > 0 ? (
                    <Link
                      href="/my-food"
                      className="inline-block font-semibold text-light-primary dark:text-dark-primary hover:underline"
                    >
                      Review items in My Food →
                    </Link>
                  ) : null}
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Recipe Results, Search, Sort & Favorites */}
          <div className="lg:col-span-7 space-y-4 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="Recipe collection tabs"
                className="inline-flex p-1 rounded-xl bg-light-surface-container dark:bg-dark-surface-container gap-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'all'}
                  onClick={() => setTab('all')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                    tab === 'all'
                      ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-primary dark:text-dark-primary'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                  }`}
                >
                  All Recipes ({recipes.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'favorites'}
                  onClick={() => setTab('favorites')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                    tab === 'favorites'
                      ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-primary dark:text-dark-primary'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                  }`}
                >
                  Favorites ({favoriteCount})
                </button>
              </div>

              {hiddenByThresholdCount > 0 ? (
                <button
                  type="button"
                  onClick={handleResetKitchenFilters}
                  className="text-xs font-medium text-light-primary dark:text-dark-primary hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Show {hiddenByThresholdCount} filtered out</span>
                </button>
              ) : null}
            </div>

            {/* Search & Sort Toolbar */}
            {recipes.length > 0 ? (
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-light-on-surface-variant dark:text-dark-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter saved recipes by name or ingredient..."
                    aria-label="Filter saved recipes"
                    className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-xs focus:outline-none focus:ring-2 focus:ring-light-primary/40"
                  />
                </div>
                <div className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-xs shrink-0">
                  <ArrowUpDown className="w-3.5 h-3.5 text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0" />
                  <label htmlFor="recipe-sort-select" className="sr-only">
                    Sort recipes
                  </label>
                  <select
                    id="recipe-sort-select"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    className="bg-transparent text-xs font-medium focus:outline-none cursor-pointer"
                  >
                    <option value="match">Sort: Best Match</option>
                    <option value="prep">Sort: Quickest Prep</option>
                    <option value="calories">Sort: Lowest Calories</option>
                    <option value="protein">Sort: Highest Protein</option>
                  </select>
                </div>
              </div>
            ) : null}

            {generating ? (
              <div
                className="space-y-3.5"
                aria-busy="true"
                aria-label="Generating recipes"
              >
                {[1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 space-y-3"
                  >
                    <div className="h-5 w-2/3 rounded-lg bg-light-surface-container dark:bg-dark-surface-container skeleton-block" />
                    <div className="h-3.5 w-full rounded-lg bg-light-surface-container dark:bg-dark-surface-container skeleton-block" />
                    <div className="h-3.5 w-1/2 rounded-lg bg-light-surface-container dark:bg-dark-surface-container skeleton-block" />
                  </div>
                ))}
              </div>
            ) : displayedRecipes.length === 0 ? (
              <div className="rounded-3xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-dashed border-light-outline-variant dark:border-dark-outline-variant p-10 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container flex items-center justify-center mx-auto">
                  <ChefHat className="w-6 h-6 text-light-primary dark:text-dark-primary" />
                </div>
                <h2 className="font-headline font-semibold text-lg">
                  {searchQuery.trim()
                    ? 'No recipes match your search'
                    : hiddenByThresholdCount > 0
                      ? 'No recipes match your current thresholds'
                      : tab === 'favorites'
                        ? 'No favorite recipes saved yet'
                        : 'Ready when you are'}
                </h2>
                <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-md mx-auto">
                  {searchQuery.trim()
                    ? `Try clearing "${searchQuery.trim()}" or switch tabs.`
                    : hiddenByThresholdCount > 0
                      ? `${hiddenByThresholdCount} saved recipe${hiddenByThresholdCount === 1 ? ' is' : 's are'} hidden because of your ${minMatchScore}% match threshold${maxPrepMinutes ? `, ${maxPrepMinutes}m prep cap,` : ''} or nutrition caps.`
                      : tab === 'favorites'
                        ? 'Tap the heart button on any recipe to save it here for quick cooking later.'
                        : 'Choose your pantry or on-hand ingredients and click Find Compatible Recipes to generate safe, threshold-matched meals.'}
                </p>
                {searchQuery.trim() || hiddenByThresholdCount > 0 ? (
                  <button
                    type="button"
                    onClick={handleResetKitchenFilters}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Kitchen Filters</span>
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="space-y-3.5">
                {displayedRecipes.map((recipe) => {
                  const overallMatch = computeWeightedRecipeMatch(
                    recipe.healthMatchScore,
                    recipe.tasteMatchScore,
                    healthPriority,
                    tastePriority
                  );
                  const exceededAlerts = evaluateNutrientThresholds(
                    recipe,
                    activeThresholds
                  ).filter((a) => a.status === 'exceeded');

                  return (
                    <article
                      key={recipe.id}
                      className="rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 space-y-3 hover:border-light-primary/40 transition"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <Link
                          href={`/recipe?id=${encodeURIComponent(recipe.id)}`}
                          className="min-w-0 flex-1 space-y-1"
                        >
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                            <span
                              className={
                                recipe.compatibilityStatus === 'caution'
                                  ? 'text-warning font-semibold inline-flex items-center gap-1'
                                  : 'text-success font-semibold inline-flex items-center gap-1'
                              }
                            >
                              {recipe.compatibilityStatus === 'caution' ? (
                                <AlertTriangle className="w-3 h-3" />
                              ) : (
                                <CheckCircle2 className="w-3 h-3" />
                              )}
                              {recipe.compatibilityStatus === 'caution'
                                ? 'Caution notes'
                                : 'Profile compatible'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                              <Clock className="w-3 h-3" />
                              {recipe.prepMinutes}m
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {recipe.servings} serving
                              {recipe.servings === 1 ? '' : 's'}
                            </span>
                          </div>
                          <h3 className="font-headline text-lg font-bold leading-snug hover:text-light-primary dark:hover:text-dark-primary transition">
                            {recipe.title}
                          </h3>
                          <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant line-clamp-2">
                            {recipe.nutritionExplanation}
                          </p>
                        </Link>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void toggleFavoriteRecipe(recipe)}
                            aria-label={
                              recipe.isFavorite
                                ? 'Remove from favorites'
                                : 'Save to favorites'
                            }
                            className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
                          >
                            <Heart
                              className={`w-4 h-4 ${
                                recipe.isFavorite
                                  ? 'fill-light-error text-light-error dark:fill-dark-error dark:text-dark-error'
                                  : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                              }`}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRecipeToDelete(recipe)}
                            aria-label={`Delete ${recipe.title}`}
                            className="w-9 h-9 rounded-xl flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error dark:hover:text-dark-error hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Unboxed Tabular Match & Nutrition Strip */}
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono tabular-nums">
                        <span className="font-bold text-light-primary dark:text-dark-primary">
                          Match {overallMatch}%
                        </span>
                        <span
                          aria-hidden="true"
                          className="text-light-outline-variant dark:text-dark-outline-variant"
                        >
                          ·
                        </span>
                        <span className="font-semibold text-light-on-surface dark:text-dark-on-surface">
                          Health {recipe.healthMatchScore}%
                        </span>
                        <span
                          aria-hidden="true"
                          className="text-light-outline-variant dark:text-dark-outline-variant"
                        >
                          ·
                        </span>
                        <span className="font-semibold text-light-on-surface dark:text-dark-on-surface">
                          Taste {recipe.tasteMatchScore}%
                        </span>
                        <span
                          aria-hidden="true"
                          className="text-light-outline-variant dark:text-dark-outline-variant"
                        >
                          ·
                        </span>
                        <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {recipe.calories} kcal · {recipe.proteinGrams}g P ·{' '}
                          {recipe.carbsGrams}g C · {recipe.fatGrams}g F
                          {typeof recipe.sugarGrams === 'number'
                            ? ` · ${recipe.sugarGrams}g sugar`
                            : ''}
                          {typeof recipe.sodiumMg === 'number'
                            ? ` · ${recipe.sodiumMg}mg Na`
                            : ''}
                        </span>
                      </div>

                      {/* Quick Ingredient Preview */}
                      <div className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant space-y-1">
                        {recipe.availableIngredients.length > 0 ? (
                          <p className="truncate">
                            <span className="font-semibold text-success">
                              On hand ({recipe.availableIngredients.length}):
                            </span>{' '}
                            {recipe.availableIngredients.slice(0, 4).join(', ')}
                            {recipe.availableIngredients.length > 4
                              ? ` +${recipe.availableIngredients.length - 4} more`
                              : ''}
                          </p>
                        ) : null}
                        {recipe.missingIngredients.length > 0 ? (
                          <p className="truncate">
                            <span className="font-semibold text-light-on-surface dark:text-dark-on-surface">
                              Need ({recipe.missingIngredients.length}):
                            </span>{' '}
                            {recipe.missingIngredients.slice(0, 4).join(', ')}
                            {recipe.missingIngredients.length > 4
                              ? ` +${recipe.missingIngredients.length - 4} more`
                              : ''}
                          </p>
                        ) : null}
                      </div>

                      {exceededAlerts.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-warning font-medium">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            Above cap:{' '}
                            {exceededAlerts
                              .map((a) => `${a.label} (${a.actual}${a.unit})`)
                              .join(', ')}
                          </span>
                        </div>
                      ) : null}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-light-outline-variant/35 dark:border-dark-outline-variant/35 text-xs">
                        <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {recipe.steps.length} cooking step
                          {recipe.steps.length === 1 ? '' : 's'} ·{' '}
                          {recipe.availableIngredients.length} on hand ·{' '}
                          {recipe.missingIngredients.length} to grab
                        </span>
                        <Link
                          href={`/recipe?id=${encodeURIComponent(recipe.id)}`}
                          className="font-semibold text-light-primary dark:text-dark-primary hover:underline whitespace-nowrap"
                        >
                          Open Recipe &amp; Cook →
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmModal
        open={Boolean(recipeToDelete)}
        title={`Delete "${recipeToDelete?.title || 'recipe'}"?`}
        description="This removes the saved recipe from your Smart Kitchen collection."
        confirmLabel="Delete Recipe"
        destructive
        loading={deletingRecipe}
        onConfirm={handleConfirmDeleteRecipe}
        onCancel={() => setRecipeToDelete(null)}
      />
    </AppShell>
  );
}
