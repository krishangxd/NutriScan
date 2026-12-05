'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ChefHat,
  Clock,
  Heart,
  Leaf,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useNutriScan } from '@/components/NutriScanProvider';
import { postAiJson } from '@/src/lib/api-client';
import type { CompatibilityStatus } from '@/src/lib/types';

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
  nutritionExplanation: string;
  availableIngredients: string[];
  missingIngredients: string[];
  usedInventoryIds: string[];
  steps: string[];
  allergyWarnings: string[];
  compatibilityStatus: CompatibilityStatus;
}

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
  const [tab, setTab] = useState<'all' | 'favorites'>('all');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeItems = useMemo(
    () => foodItems.filter((i) => i.consumptionStatus === 'active'),
    [foodItems]
  );

  // Strictly waste-aware safety gate: ONLY independently assessed suitable_for_use items
  const suitableItems = useMemo(
    () => activeItems.filter((i) => i.latestSuitability === 'suitable_for_use'),
    [activeItems]
  );

  const excludedCount = activeItems.length - suitableItems.length;

  const displayedRecipes = useMemo(() => {
    const base =
      tab === 'favorites' ? recipes.filter((r) => r.isFavorite) : recipes;
    const weightTotal = Math.max(1, healthPriority + tastePriority);
    return [...base].sort((a, b) => {
      const scoreA =
        (a.healthMatchScore * healthPriority +
          a.tasteMatchScore * tastePriority) /
        weightTotal;
      const scoreB =
        (b.healthMatchScore * healthPriority +
          b.tasteMatchScore * tastePriority) /
        weightTotal;
      return scoreB - scoreA;
    });
  }, [recipes, tab, healthPriority, tastePriority]);

  const handleFindRecipes = async () => {
    setGenerating(true);
    setError(null);
    try {
      const payload = {
        inventory: suitableItems.map((i) => ({
          id: i.id,
          name: i.name,
          category: i.category,
          quantityAmount: i.quantityAmount,
          quantityUnit: i.quantityUnit,
          latestFreshnessLabel:
            i.latestFreshnessWindow || 'Suitable for use',
          latestSuitability: i.latestSuitability,
        })),
        healthPriority,
        tastePriority,
        cookWithWhatIHave,
        count: 3,
        nutritionProfile: nutritionProfile
          ? {
              enabled: nutritionProfile.enabled,
              allergies: nutritionProfile.allergies,
              intolerances: nutritionProfile.intolerances,
              dietaryPreferences: nutritionProfile.dietaryPreferences,
              customRestrictions: nutritionProfile.customRestrictions,
              healthcareGuidanceNote: nutritionProfile.healthcareGuidanceNote,
            }
          : undefined,
      };

      const res = await postAiJson<{ recipes: RecommendApiRecipe[] }>(
        '/api/recipes/recommend',
        payload
      );

      if (!res.recipes || res.recipes.length === 0) {
        setError(
          'No safe matching recipes passed your allergen and dietary filters. Try adjusting your ingredients or priorities.'
        );
        return;
      }

      await saveGeneratedRecipesBatch(res.recipes);
      setTab('all');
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

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-light-secondary dark:text-dark-secondary">
              Waste-Aware Recipe Intelligence
            </p>
            <h1 className="font-headline text-3xl font-bold tracking-tight">
              Smart Kitchen
            </h1>
            <p className="text-xs sm:text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
              Set Health and Taste priorities independently — NutriScan builds
              recipes around food assessed as suitable for use.
            </p>
          </div>
          <div className="text-xs font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {suitableItems.length} suitable pantry item
            {suitableItems.length === 1 ? '' : 's'} ready
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Independent Priority Sliders & Controls */}
          <div className="lg:col-span-5 space-y-4">
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-6 space-y-5 shadow-xs">
              {/* Independent Health Priority Slider */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="health-slider"
                    className="text-sm font-semibold"
                  >
                    Health Priority
                  </label>
                  <span className="font-mono text-xs font-semibold px-2.5 py-1 rounded-lg bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container tabular-nums">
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
                  <span className="font-mono text-xs font-semibold px-2.5 py-1 rounded-lg bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container tabular-nums">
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
                  Aromatics, bold seasoning depth, and satisfying textures.
                </p>
              </div>

              {/* Cook With What I Have Toggle */}
              <label className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container cursor-pointer">
                <div>
                  <p className="text-sm font-semibold">Cook With What I Have</p>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Prioritize recipes using your suitable inventory items first
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={cookWithWhatIHave}
                  onChange={(e) => setCookWithWhatIHave(e.target.checked)}
                  className="w-4 h-4 accent-light-primary dark:accent-dark-primary cursor-pointer"
                />
              </label>

              <button
                type="button"
                disabled={generating}
                onClick={() => void handleFindRecipes()}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm inline-flex items-center justify-center gap-2 hover:opacity-95 transition disabled:opacity-55 cursor-pointer"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Crafting Validated Recipes...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Find Recipes</span>
                  </>
                )}
              </button>

              {error ? (
                <div className="p-3.5 rounded-xl bg-light-error-container/75 dark:bg-dark-error-container/75 text-light-on-error-container dark:text-dark-on-error-container text-xs flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              ) : null}
            </section>

            {/* Safety & Dietary Gate Transparency */}
            <div className="rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/40 dark:border-dark-outline-variant/40 p-4 space-y-2.5 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <div className="flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-success shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  <strong>Suitability gate:</strong> Only active items scanned
                  as <strong>Suitable for use</strong> are passed to Smart
                  Kitchen.
                  {excludedCount > 0
                    ? ` ${excludedCount} active item${excludedCount === 1 ? ' is' : 's are'} currently excluded (unassessed or flagged for inspection) until scanned as suitable.`
                    : ''}
                </p>
              </div>
              {nutritionProfile?.enabled ? (
                <div className="flex items-start gap-2 pt-1 border-t border-light-outline-variant/30 dark:border-dark-outline-variant/30">
                  <Leaf className="w-4 h-4 text-light-primary dark:text-dark-primary shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong>Dietary profile active:</strong>{' '}
                    {nutritionProfile.allergies.length > 0
                      ? `Strictly excluding ${nutritionProfile.allergies.join(', ')}. `
                      : ''}
                    {nutritionProfile.dietaryPreferences.length > 0
                      ? `Preferences: ${nutritionProfile.dietaryPreferences.join(', ')}.`
                      : 'Deterministic compatibility checks enabled.'}
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          {/* Right Column: Recipe Results & Favorites */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between gap-3">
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
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    tab === 'all'
                      ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-primary dark:text-dark-primary shadow-xs'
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
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    tab === 'favorites'
                      ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-primary dark:text-dark-primary shadow-xs'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                  }`}
                >
                  Favorites ({recipes.filter((r) => r.isFavorite).length})
                </button>
              </div>
            </div>

            {displayedRecipes.length === 0 ? (
              <div className="rounded-3xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-dashed border-light-outline-variant dark:border-dark-outline-variant p-10 text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container flex items-center justify-center mx-auto">
                  <ChefHat className="w-6 h-6 text-light-primary dark:text-dark-primary" />
                </div>
                <h2 className="font-headline font-semibold text-lg">
                  {tab === 'favorites'
                    ? 'No favorite recipes saved yet'
                    : 'Ready when you are'}
                </h2>
                <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-md mx-auto">
                  {tab === 'favorites'
                    ? 'Tap the heart button on any recipe you enjoy to save it here for quick cooking later.'
                    : 'Set your Health and Taste sliders and click Find Recipes to generate allergen-checked meals tailored to your kitchen.'}
                </p>
              </div>
            ) : (
              <div className="space-y-3.5">
                {displayedRecipes.map((recipe) => (
                  <article
                    key={recipe.id}
                    className="rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 space-y-3 hover:border-light-primary/40 transition"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <Link
                        href={`/recipe?id=${encodeURIComponent(recipe.id)}`}
                        className="min-w-0 flex-1 space-y-1"
                      >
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
                          className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container cursor-pointer"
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
                          onClick={() => void removeRecipe(recipe.id)}
                          aria-label={`Delete ${recipe.title}`}
                          className="w-9 h-9 rounded-xl flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error dark:hover:text-dark-error hover:bg-light-surface-container dark:hover:bg-dark-surface-container cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="px-2.5 py-1 rounded-lg bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-mono font-semibold">
                        Health {recipe.healthMatchScore}%
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-light-surface-container dark:bg-dark-surface-container font-mono font-semibold">
                        Taste {recipe.tasteMatchScore}%
                      </span>
                      <span className="inline-flex items-center gap-1 text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono">
                        <Clock className="w-3.5 h-3.5" />
                        {recipe.prepMinutes}m
                      </span>
                      <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono">
                        {recipe.calories} kcal · {recipe.proteinGrams}g P
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-light-outline-variant/35 dark:border-dark-outline-variant/35 text-xs">
                      <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                        <strong className="text-success">
                          {recipe.availableIngredients.length} on hand
                        </strong>{' '}
                        · {recipe.missingIngredients.length} to grab
                      </span>
                      <Link
                        href={`/recipe?id=${encodeURIComponent(recipe.id)}`}
                        className="font-semibold text-light-primary dark:text-dark-primary hover:underline"
                      >
                        Open Recipe & Cook →
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
