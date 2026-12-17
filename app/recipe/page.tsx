'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Heart,
  Loader2,
  Pause,
  Play,
  Printer,
  ShieldAlert,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useNutriScan } from '@/components/NutriScanProvider';
import { postAiJson } from '@/src/lib/api-client';
import {
  evaluateNutrientThresholds,
  normalizeThresholds,
} from '@/src/lib/nutrition-thresholds';
import type { SubstitutionOption } from '@/src/lib/types';

function formatTimer(totalSeconds: number): string {
  const m = Math.floor(Math.max(0, totalSeconds) / 60);
  const s = Math.max(0, totalSeconds) % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function RecipeDetailsContent() {
  const searchParams = useSearchParams();
  const requestedId = searchParams.get('id');

  const {
    recipes,
    foodItems,
    cookingSessions,
    nutritionProfile,
    toggleFavoriteRecipe,
    patchRecipeIngredients,
    startCooking,
    updateCookingSteps,
    finishCooking,
    setFoodItemStatus,
  } = useNutriScan();

  const recipe = useMemo(
    () => recipes.find((r) => r.id === requestedId) ?? recipes[0] ?? null,
    [recipes, requestedId]
  );

  const activeSession = useMemo(
    () =>
      recipe
        ? cookingSessions.find(
            (s) => s.recipeId === recipe.id && s.status === 'in_progress'
          ) || null
        : null,
    [cookingSessions, recipe]
  );

  const [copied, setCopied] = useState(false);
  const [localSteps, setLocalSteps] = useState<number[] | null>(null);
  const [timerOverride, setTimerOverride] = useState<{
    sessionId: string;
    seconds: number;
    running: boolean;
  } | null>(null);
  const [startingCook, setStartingCook] = useState(false);

  // Finish cooking + Update Inventory After Cooking modal
  const [finishModalOpen, setFinishModalOpen] = useState(false);
  const [selectedConsumeIds, setSelectedConsumeIds] = useState<string[]>([]);
  const [finishingCook, setFinishingCook] = useState(false);

  // Substitute Ingredients modal
  const [subTarget, setSubTarget] = useState<{
    text: string;
    bucket: 'available' | 'missing';
    index: number;
  } | null>(null);
  const [subLoading, setSubLoading] = useState(false);
  const [subOptions, setSubOptions] = useState<SubstitutionOption[]>([]);
  const [subError, setSubError] = useState<string | null>(null);

  const completedSteps =
    localSteps ?? activeSession?.completedStepIndices ?? [];

  const activeTimer =
    activeSession && timerOverride?.sessionId === activeSession.id
      ? timerOverride
      : activeSession
        ? {
            sessionId: activeSession.id,
            seconds: activeSession.totalMinutes * 60,
            running: true,
          }
        : null;

  const secondsLeft =
    activeTimer?.seconds ?? (recipe ? recipe.prepMinutes * 60 : 0);
  const timerRunning = activeTimer?.running ?? false;

  useEffect(() => {
    if (!activeSession || !timerRunning) return;
    const sessionId = activeSession.id;
    const defaultSeconds = activeSession.totalMinutes * 60;
    const id = window.setInterval(() => {
      setTimerOverride((prev) => {
        const current =
          prev && prev.sessionId === sessionId
            ? prev.seconds
            : defaultSeconds;
        return {
          sessionId,
          seconds: current > 1 ? current - 1 : 0,
          running: current > 1,
        };
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeSession, timerRunning]);

  const usedInventoryItems = useMemo(() => {
    if (!recipe) return [];
    const idSet = new Set(recipe.usedInventoryIds);
    return foodItems.filter(
      (item) => item.consumptionStatus === 'active' && idSet.has(item.id)
    );
  }, [foodItems, recipe]);

  const recipeThresholdAlerts = useMemo(() => {
    if (!recipe) return [];
    return evaluateNutrientThresholds(
      recipe,
      normalizeThresholds(nutritionProfile)
    );
  }, [recipe, nutritionProfile]);

  if (!recipe) {
    return (
      <AppShell>
        <div className="max-w-md mx-auto py-16 text-center space-y-4">
          <h1 className="font-headline text-2xl font-bold">Recipe not found</h1>
          <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Generate or open a recipe from Smart Kitchen first.
          </p>
          <Link
            href="/kitchen"
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold inline-flex items-center gap-2"
          >
            Back to Smart Kitchen
          </Link>
        </div>
      </AppShell>
    );
  }

  const handleCopyIngredients = () => {
    const all = [
      ...recipe.availableIngredients,
      ...recipe.missingIngredients,
    ].join('\n');
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(all).catch(() => {});
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleToggleStep = async (stepIndex: number) => {
    const next = completedSteps.includes(stepIndex)
      ? completedSteps.filter((i) => i !== stepIndex)
      : [...completedSteps, stepIndex].sort((a, b) => a - b);
    setLocalSteps(next);
    if (activeSession) {
      await updateCookingSteps(activeSession, next);
    }
  };

  const handleStartCooking = async () => {
    setStartingCook(true);
    try {
      const created = await startCooking(recipe);
      setLocalSteps([]);
      setTimerOverride({
        sessionId: created.id,
        seconds: recipe.prepMinutes * 60,
        running: true,
      });
    } finally {
      setStartingCook(false);
    }
  };

  const toggleTimerRunning = () => {
    if (!activeSession) return;
    setTimerOverride({
      sessionId: activeSession.id,
      seconds: secondsLeft,
      running: !timerRunning,
    });
  };

  const openFinishModal = () => {
    setSelectedConsumeIds(usedInventoryItems.map((i) => i.id));
    setFinishModalOpen(true);
  };

  const handleConfirmFinishCooking = async () => {
    if (!activeSession) return;
    setFinishingCook(true);
    try {
      for (const id of selectedConsumeIds) {
        const item = foodItems.find((i) => i.id === id);
        if (item && item.consumptionStatus === 'active') {
          await setFoodItemStatus(item, 'consumed');
        }
      }
      await finishCooking(
        activeSession,
        'completed',
        completedSteps,
        selectedConsumeIds.length > 0
      );
      setTimerOverride(null);
      setLocalSteps(null);
      setFinishModalOpen(false);
    } finally {
      setFinishingCook(false);
    }
  };

  const openSubstitution = async (
    text: string,
    bucket: 'available' | 'missing',
    index: number
  ) => {
    setSubTarget({ text, bucket, index });
    setSubOptions([]);
    setSubError(null);
    setSubLoading(true);

    try {
      const suitableInventory = foodItems
        .filter(
          (i) =>
            i.consumptionStatus === 'active' &&
            i.latestSuitability === 'suitable_for_use'
        )
        .map((i) => ({
          id: i.id,
          name: i.name,
          category: i.category,
          quantityAmount: i.quantityAmount,
          quantityUnit: i.quantityUnit,
          latestFreshnessLabel: i.latestFreshnessWindow || 'Suitable for use',
          latestSuitability: i.latestSuitability,
        }));

      const res = await postAiJson<{
        ingredient: string;
        substitutions: SubstitutionOption[];
      }>('/api/recipes/substitute', {
        recipeTitle: recipe.title,
        ingredientName: text,
        inventory: suitableInventory,
        nutritionProfile: nutritionProfile
          ? {
              enabled: nutritionProfile.enabled,
              allergies: nutritionProfile.allergies,
              intolerances: nutritionProfile.intolerances,
              dietaryPreferences: nutritionProfile.dietaryPreferences,
              medicalConditions: nutritionProfile.medicalConditions,
              customRestrictions: nutritionProfile.customRestrictions,
              healthcareGuidanceNote: nutritionProfile.healthcareGuidanceNote,
            }
          : undefined,
      });

      setSubOptions(res.substitutions || []);
    } catch (err) {
      setSubError(
        err instanceof Error
          ? err.message
          : 'Could not load ingredient substitutions.'
      );
    } finally {
      setSubLoading(false);
    }
  };

  const applySubstitution = async (option: SubstitutionOption) => {
    if (!subTarget) return;
    const replacementLabel = `${option.ratio} ${option.substitute}`.trim();
    const nextAvailable = [...recipe.availableIngredients];
    const nextMissing = [...recipe.missingIngredients];

    if (subTarget.bucket === 'available') {
      nextAvailable.splice(subTarget.index, 1);
    } else {
      nextMissing.splice(subTarget.index, 1);
    }

    if (option.inInventory) {
      nextAvailable.push(replacementLabel);
    } else {
      nextMissing.push(replacementLabel);
    }

    await patchRecipeIngredients(recipe, {
      availableIngredients: nextAvailable,
      missingIngredients: nextMissing,
      allergyWarnings: recipe.allergyWarnings,
      compatibilityStatus: recipe.compatibilityStatus,
    });
    setSubTarget(null);
  };

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto space-y-6 pb-20">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/kitchen"
              className="w-10 h-10 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition"
              aria-label="Back to Smart Kitchen"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-light-secondary dark:text-dark-secondary">
                {activeSession ? 'Cooking Mode Active' : 'Smart Kitchen Recipe'}
              </p>
              <h1 className="font-headline text-2xl sm:text-3xl font-bold">
                {recipe.title}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            <button
              type="button"
              onClick={() => void toggleFavoriteRecipe(recipe)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
            >
              <Heart
                className={`w-4 h-4 ${
                  recipe.isFavorite
                    ? 'fill-light-error text-light-error dark:fill-dark-error dark:text-dark-error'
                    : ''
                }`}
              />
              <span>{recipe.isFavorite ? 'Saved' : 'Favorite'}</span>
            </button>
            <button
              type="button"
              onClick={handleCopyIngredients}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-success" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy List</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
          </div>
        </div>

        {/* Active Cooking Mode Banner */}
        {activeSession ? (
          <section className="rounded-3xl bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center font-mono text-base font-bold tabular-nums">
                {formatTimer(secondsLeft)}
              </div>
              <div>
                <p className="font-headline font-semibold text-base">
                  Cooking Mode in Progress
                </p>
                <p className="text-xs opacity-85">
                  {completedSteps.length} of {recipe.steps.length} steps
                  completed
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleTimerRunning}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {timerRunning ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    <span>Pause</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" />
                    <span>Resume</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={openFinishModal}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-light-surface-container-lowest dark:bg-dark-primary text-light-primary dark:text-dark-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Finish & Update Inventory</span>
              </button>
            </div>
          </section>
        ) : null}

        {/* Allergy & Cross-Contact Warnings */}
        {recipe.allergyWarnings.length > 0 ? (
          <section className="rounded-2xl bg-warning/10 border border-warning/30 p-4 space-y-2 text-xs">
            <div className="flex items-center gap-2 font-semibold text-warning">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Dietary & Cross-Contact Notes</span>
            </div>
            <ul className="space-y-1 text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {recipe.allergyWarnings.map((warn) => (
                <li key={warn}>• {warn}</li>
              ))}
            </ul>
          </section>
        ) : null}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Nutrition & Ingredients */}
          <div className="lg:col-span-5 space-y-5">
            {/* Estimated Nutrition */}
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 space-y-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-headline font-semibold text-base">
                  Estimated Nutrition
                </span>
                <span className="font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {recipe.servings} serving{recipe.servings === 1 ? '' : 's'} ·{' '}
                  {recipe.prepMinutes}m
                </span>
              </div>

              <div className="grid grid-cols-4 gap-2 text-center">
                <div className="p-2.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container">
                  <p className="font-mono font-bold text-base tabular-nums">
                    {recipe.calories}
                  </p>
                  <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    kcal
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container">
                  <p className="font-mono font-bold text-base tabular-nums">
                    {recipe.proteinGrams}g
                  </p>
                  <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Protein
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container">
                  <p className="font-mono font-bold text-base tabular-nums">
                    {recipe.carbsGrams}g
                  </p>
                  <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Carbs
                  </p>
                </div>
                <div className="p-2.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container">
                  <p className="font-mono font-bold text-base tabular-nums">
                    {recipe.fatGrams}g
                  </p>
                  <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Fat
                  </p>
                </div>
              </div>

              {(typeof recipe.fiberGrams === 'number' ||
                typeof recipe.sugarGrams === 'number' ||
                typeof recipe.sodiumMg === 'number' ||
                typeof recipe.saturatedFatGrams === 'number') && (
                <div className="grid grid-cols-4 gap-2 text-center">
                  <div className="p-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container">
                    <p className="font-mono font-semibold text-sm tabular-nums">
                      {typeof recipe.fiberGrams === 'number'
                        ? `${recipe.fiberGrams}g`
                        : '—'}
                    </p>
                    <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Fiber
                    </p>
                  </div>
                  <div className="p-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container">
                    <p className="font-mono font-semibold text-sm tabular-nums">
                      {typeof recipe.sugarGrams === 'number'
                        ? `${recipe.sugarGrams}g`
                        : '—'}
                    </p>
                    <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Sugar
                    </p>
                  </div>
                  <div className="p-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container">
                    <p className="font-mono font-semibold text-sm tabular-nums">
                      {typeof recipe.saturatedFatGrams === 'number'
                        ? `${recipe.saturatedFatGrams}g`
                        : '—'}
                    </p>
                    <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Sat. Fat
                    </p>
                  </div>
                  <div className="p-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container">
                    <p className="font-mono font-semibold text-sm tabular-nums">
                      {typeof recipe.sodiumMg === 'number'
                        ? `${recipe.sodiumMg}mg`
                        : '—'}
                    </p>
                    <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Sodium
                    </p>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2 text-xs">
                <span className="px-2.5 py-1 rounded-lg bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-mono font-semibold">
                  Health {recipe.healthMatchScore}%
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-light-surface-container dark:bg-dark-surface-container font-mono font-semibold">
                  Taste {recipe.tasteMatchScore}%
                </span>
              </div>

              {recipeThresholdAlerts.length > 0 ? (
                <div className="p-3 rounded-xl bg-warning/10 border border-warning/30 space-y-1 text-xs">
                  <p className="font-semibold text-warning flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Threshold Alerts</span>
                  </p>
                  <ul className="space-y-0.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {recipeThresholdAlerts.map((a) => (
                      <li key={a.metric}>• {a.detail}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {recipe.nutritionExplanation ? (
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                  {recipe.nutritionExplanation}
                </p>
              ) : null}
            </section>

            {/* Ingredients with Substitution Action */}
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-headline font-semibold text-base">
                  Ingredients
                </h2>
                <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Tap Swap to substitute
                </span>
              </div>

              <div className="divide-y divide-light-outline-variant/35 dark:divide-dark-outline-variant/35">
                {recipe.availableIngredients.map((ing, idx) => (
                  <div
                    key={`avail-${idx}-${ing}`}
                    className="py-2.5 flex items-center justify-between gap-2 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-medium truncate">{ing}</p>
                      <span className="text-[11px] font-semibold text-success">
                        Available in My Food
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void openSubstitution(ing, 'available', idx)
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-light-surface-container dark:hover:bg-dark-surface-container shrink-0 cursor-pointer"
                    >
                      <ArrowLeftRight className="w-3 h-3" />
                      <span>Swap</span>
                    </button>
                  </div>
                ))}

                {recipe.missingIngredients.map((ing, idx) => (
                  <div
                    key={`miss-${idx}-${ing}`}
                    className="py-2.5 flex items-center justify-between gap-2 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-medium truncate">{ing}</p>
                      <span className="text-[11px] font-semibold text-warning">
                        Missing / Pantry staple
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void openSubstitution(ing, 'missing', idx)}
                      className="px-2.5 py-1.5 rounded-lg border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-light-surface-container dark:hover:bg-dark-surface-container shrink-0 cursor-pointer"
                    >
                      <ArrowLeftRight className="w-3 h-3" />
                      <span>Swap</span>
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Right Column: Step-by-Step Instructions + Start Cooking */}
          <div className="lg:col-span-7 space-y-5">
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-headline font-semibold text-lg">
                  Instructions
                </h2>
                <span className="text-xs font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  {recipe.prepMinutes} min
                </span>
              </div>

              <ol className="space-y-3">
                {recipe.steps.map((stepText, idx) => {
                  const done = completedSteps.includes(idx);
                  return (
                    <li
                      key={idx}
                      className="p-4 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container flex items-start gap-3"
                    >
                      <input
                        type="checkbox"
                        checked={done}
                        onChange={() => void handleToggleStep(idx)}
                        aria-label={`Mark step ${idx + 1} complete`}
                        className="mt-1 w-4 h-4 accent-light-primary dark:accent-dark-primary cursor-pointer shrink-0"
                      />
                      <div className="space-y-0.5">
                        <span className="text-[11px] font-mono font-semibold text-light-secondary dark:text-dark-secondary">
                          Step {idx + 1}
                        </span>
                        <p
                          className={`text-sm leading-relaxed ${
                            done
                              ? 'line-through opacity-60'
                              : 'text-light-on-surface dark:text-dark-on-surface'
                          }`}
                        >
                          {stepText}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>

              {!activeSession ? (
                <button
                  type="button"
                  disabled={startingCook}
                  onClick={() => void handleStartCooking()}
                  className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm inline-flex items-center justify-center gap-2 hover:opacity-95 transition cursor-pointer disabled:opacity-50"
                >
                  {startingCook ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Play className="w-4 h-4 fill-current" />
                  )}
                  <span>Start Cooking Mode ({recipe.prepMinutes}m)</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={openFinishModal}
                  className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm inline-flex items-center justify-center gap-2 hover:opacity-95 transition cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Complete Cooking & Update Inventory</span>
                </button>
              )}
            </section>
          </div>
        </div>
      </div>

      {/* Substitute Ingredients Modal */}
      {subTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sub-modal-title"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-light-secondary dark:text-dark-secondary">
                  Substitute Ingredient
                </p>
                <h2
                  id="sub-modal-title"
                  className="font-headline text-lg font-bold"
                >
                  Replace &ldquo;{subTarget.text}&rdquo;
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSubTarget(null)}
                aria-label="Close substitution dialog"
                className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {subLoading ? (
              <div className="py-8 flex items-center justify-center gap-2 text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Checking allergen-safe substitutions...</span>
              </div>
            ) : subError ? (
              <div className="p-3.5 rounded-xl bg-light-error-container/75 dark:bg-dark-error-container/75 text-light-on-error-container dark:text-dark-on-error-container text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{subError}</span>
              </div>
            ) : subOptions.length === 0 ? (
              <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                No compatible substitutions found for your current dietary
                profile.
              </p>
            ) : (
              <div className="space-y-2.5">
                {subOptions.map((opt) => (
                  <button
                    key={opt.substitute}
                    type="button"
                    onClick={() => void applySubstitution(opt)}
                    className="w-full text-left p-3.5 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-secondary-container/50 dark:hover:bg-dark-secondary-container/50 transition space-y-1 cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm">
                        {opt.substitute}
                      </span>
                      <span className="text-[11px] font-mono text-light-primary dark:text-dark-primary">
                        {opt.inInventory ? 'In My Food' : opt.ratio}
                      </span>
                    </div>
                    <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Ratio: {opt.ratio} · {opt.nutritionNote}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Update Inventory After Cooking Modal */}
      {finishModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="finish-cook-title"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-6 space-y-4 shadow-xl">
            <h2
              id="finish-cook-title"
              className="font-headline text-xl font-bold"
            >
              Update Inventory After Cooking
            </h2>
            <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Select any pantry items you finished while making{' '}
              <strong>{recipe.title}</strong> so NutriScan marks them as
              consumed.
            </p>

            {usedInventoryItems.length > 0 ? (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {usedInventoryItems.map((inv) => {
                  const checked = selectedConsumeIds.includes(inv.id);
                  return (
                    <label
                      key={inv.id}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container cursor-pointer"
                    >
                      <span className="text-sm font-medium">
                        {inv.name} ({inv.quantityAmount} {inv.quantityUnit})
                      </span>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setSelectedConsumeIds((prev) =>
                            e.target.checked
                              ? [...prev, inv.id]
                              : prev.filter((id) => id !== inv.id)
                          );
                        }}
                        className="w-4 h-4 accent-light-primary dark:accent-dark-primary"
                      />
                    </label>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container">
                No linked active inventory items require updates for this
                recipe.
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFinishModalOpen(false)}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant text-sm font-medium cursor-pointer"
              >
                Keep Cooking
              </button>
              <button
                type="button"
                disabled={finishingCook}
                onClick={() => void handleConfirmFinishCooking()}
                className="min-h-[42px] px-5 py-2 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {finishingCook ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : null}
                <span>Complete Session</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}

export default function RecipeDetailsPage() {
  return (
    <Suspense
      fallback={
        <AppShell>
          <div className="flex items-center justify-center py-20 text-sm gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading recipe...</span>
          </div>
        </AppShell>
      }
    >
      <RecipeDetailsContent />
    </Suspense>
  );
}
