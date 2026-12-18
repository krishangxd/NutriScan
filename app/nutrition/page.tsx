'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Eye,
  EyeOff,
  HeartPulse,
  Loader2,
  Lock,
  Plus,
  RotateCcw,
  Save,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ConfirmModal } from '@/components/ConfirmModal';
import { useNutriScan } from '@/components/NutriScanProvider';
import {
  DEFAULT_NUTRITION_THRESHOLDS,
  MAX_USER_AGE,
  MIN_USER_AGE,
  THRESHOLD_BOUNDS,
  getAgeNutritionBracket,
  normalizeThresholds,
  validateAgeInput,
  validateThresholdsInput,
} from '@/src/lib/nutrition-thresholds';
import {
  hasPrivacyPasscode,
  isNutritionUnlocked,
  lockNutritionSession,
  verifyPrivacyPasscode,
} from '@/src/lib/privacy-passcode';
import {
  MEDICAL_CONDITION_PRESETS,
  type NutriNutritionProfile,
} from '@/src/lib/types';

const COMMON_ALLERGENS = [
  'Peanuts',
  'Tree Nuts',
  'Dairy',
  'Eggs',
  'Gluten',
  'Wheat',
  'Soy',
  'Shellfish',
  'Fish',
  'Sesame',
];

const DIETARY_OPTIONS = [
  'Mediterranean',
  'Plant-Forward',
  'High-Protein',
  'Vegetarian',
  'Vegan',
  'Pescatarian',
  'Whole Foods',
];

const RESTRICTION_PRESETS = [
  'Low Sodium',
  'Low Added Sugar',
  'High Fiber',
  'Heart-Conscious Fats',
];

export default function PersonalNutritionPage() {
  const {
    nutritionProfile,
    nutritionDocExists,
    saveNutritionProfile,
    removeNutritionProfile,
  } = useNutriScan();

  const [unlocked, setUnlocked] = useState<boolean>(() => isNutritionUnlocked());
  const [passcodeInput, setPasscodeInput] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const hasPasscode = hasPrivacyPasscode();

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcodeInput.trim()) {
      setUnlockError('Enter your privacy passcode to continue.');
      return;
    }
    setVerifying(true);
    setUnlockError(null);
    try {
      const ok = await verifyPrivacyPasscode(passcodeInput);
      if (!ok) {
        setUnlockError('Incorrect passcode. Please try again.');
        return;
      }
      setPasscodeInput('');
      setUnlocked(true);
    } finally {
      setVerifying(false);
    }
  };

  if (hasPasscode && !unlocked) {
    return (
      <AppShell>
        <div className="max-w-md mx-auto py-12">
          <form
            onSubmit={handleUnlock}
            className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-6 sm:p-7 space-y-5"
          >
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </span>
              <div>
                <h1 className="font-headline text-xl font-bold">
                  Nutrition Profile Locked
                </h1>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Enter your local privacy passcode to view or edit medical conditions.
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="unlock-passcode"
                className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
              >
                Privacy Passcode
              </label>
              <div className="relative">
                <input
                  id="unlock-passcode"
                  type={showPasscode ? 'text' : 'password'}
                  value={passcodeInput}
                  onChange={(e) => {
                    setPasscodeInput(e.target.value);
                    setUnlockError(null);
                  }}
                  autoComplete="current-password"
                  className="w-full min-h-[44px] pl-3.5 pr-11 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPasscode((prev) => !prev)}
                  aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high cursor-pointer"
                >
                  {showPasscode ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {unlockError ? (
              <p
                role="alert"
                className="p-3 rounded-xl bg-light-error-container/75 dark:bg-dark-error-container/75 text-light-on-error-container dark:text-dark-on-error-container text-xs"
              >
                {unlockError}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={verifying}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-95 transition cursor-pointer disabled:opacity-50"
            >
              {verifying ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              <span>Unlock Nutrition Profile</span>
            </button>
          </form>
        </div>
      </AppShell>
    );
  }

  const profileKey = `${nutritionDocExists ? 'saved' : 'default'}-${nutritionProfile?.updatedAt || 'init'}`;

  return (
    <PersonalNutritionForm
      key={profileKey}
      initialProfile={nutritionProfile}
      nutritionDocExists={nutritionDocExists}
      hasPasscode={hasPasscode}
      savedNotice={savedNotice}
      onSavedNoticeChange={setSavedNotice}
      onLockNow={() => {
        lockNutritionSession();
        setUnlocked(false);
      }}
      saveNutritionProfile={saveNutritionProfile}
      removeNutritionProfile={removeNutritionProfile}
    />
  );
}

function PersonalNutritionForm({
  initialProfile,
  nutritionDocExists,
  hasPasscode,
  savedNotice,
  onSavedNoticeChange,
  onLockNow,
  saveNutritionProfile,
  removeNutritionProfile,
}: {
  initialProfile: NutriNutritionProfile | null;
  nutritionDocExists: boolean;
  hasPasscode: boolean;
  savedNotice: string | null;
  onSavedNoticeChange: (msg: string | null) => void;
  onLockNow: () => void;
  saveNutritionProfile: (
    input: Omit<NutriNutritionProfile, 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<NutriNutritionProfile>;
  removeNutritionProfile: () => Promise<void>;
}) {
  const [enabled, setEnabled] = useState(initialProfile?.enabled ?? true);
  const [ageInput, setAgeInput] = useState(
    initialProfile?.age !== undefined ? String(initialProfile.age) : ''
  );
  const [allergies, setAllergies] = useState<string[]>(
    initialProfile?.allergies ?? []
  );
  const [intolerances, setIntolerances] = useState<string[]>(
    initialProfile?.intolerances ?? []
  );
  const [dietaryPreferences, setDietaryPreferences] = useState<string[]>(
    initialProfile?.dietaryPreferences ?? []
  );
  const [medicalConditions, setMedicalConditions] = useState<string[]>(
    initialProfile?.medicalConditions ?? []
  );
  const [customRestrictions, setCustomRestrictions] = useState<string[]>(
    initialProfile?.customRestrictions ?? []
  );
  const [healthcareGuidanceNote, setHealthcareGuidanceNote] = useState(
    initialProfile?.healthcareGuidanceNote ?? ''
  );
  const [proteinTargetGrams, setProteinTargetGrams] = useState(
    initialProfile?.proteinTargetGrams ?? 75
  );
  const [fiberTargetGrams, setFiberTargetGrams] = useState(
    initialProfile?.fiberTargetGrams ?? 28
  );
  const initialThresholds = normalizeThresholds(initialProfile);
  const [maxCaloriesPerServing, setMaxCaloriesPerServing] = useState(
    initialThresholds.maxCaloriesPerServing
  );
  const [maxSugarGrams, setMaxSugarGrams] = useState(
    initialThresholds.maxSugarGrams
  );
  const [maxCarbsGrams, setMaxCarbsGrams] = useState(
    initialThresholds.maxCarbsGrams
  );
  const [maxSodiumMg, setMaxSodiumMg] = useState(
    initialThresholds.maxSodiumMg
  );
  const [maxSaturatedFatGrams, setMaxSaturatedFatGrams] = useState(
    initialThresholds.maxSaturatedFatGrams
  );
  const [minConfidenceThreshold, setMinConfidenceThreshold] = useState(
    initialThresholds.minConfidenceThreshold
  );
  const [minRecipeMatchScore, setMinRecipeMatchScore] = useState(
    initialThresholds.minRecipeMatchScore
  );

  const [allergyInput, setAllergyInput] = useState('');
  const [intoleranceInput, setIntoleranceInput] = useState('');
  const [conditionInput, setConditionInput] = useState('');
  const [restrictionInput, setRestrictionInput] = useState('');

  const [saving, setSaving] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const ageValidation = validateAgeInput(ageInput);
  const ageBracket =
    ageValidation.age !== undefined
      ? getAgeNutritionBracket(ageValidation.age)
      : null;

  const toggleInList = (
    list: string[],
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    value: string
  ) => {
    setter(
      list.includes(value) ? list.filter((i) => i !== value) : [...list, value]
    );
  };

  const addCustomTag = (
    value: string,
    list: string[],
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    clearInput: () => void,
    maxCount = 20
  ) => {
    const clean = value.trim();
    if (!clean) return;
    if (list.length >= maxCount) {
      setFormError(`You can add up to ${maxCount} entries in this section.`);
      return;
    }
    setFormError(null);
    if (!list.some((i) => i.toLowerCase() === clean.toLowerCase())) {
      setter([...list, clean]);
    }
    clearInput();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    onSavedNoticeChange(null);

    if (ageValidation.error) {
      setFormError(ageValidation.error);
      return;
    }

    if (
      proteinTargetGrams < 10 ||
      proteinTargetGrams > 400 ||
      fiberTargetGrams < 5 ||
      fiberTargetGrams > 120
    ) {
      setFormError(
        'Protein target must be between 10–400g and fiber target between 5–120g.'
      );
      return;
    }

    const thresholdPayload = {
      maxCaloriesPerServing,
      maxSugarGrams,
      maxCarbsGrams,
      maxSodiumMg,
      maxSaturatedFatGrams,
      minConfidenceThreshold,
      minRecipeMatchScore,
    };
    const thresholdError = validateThresholdsInput(thresholdPayload);
    if (thresholdError) {
      setFormError(thresholdError);
      return;
    }

    setSaving(true);
    try {
      await saveNutritionProfile({
        enabled,
        ...(ageValidation.age !== undefined ? { age: ageValidation.age } : {}),
        allergies,
        intolerances,
        dietaryPreferences,
        medicalConditions,
        customRestrictions,
        healthcareGuidanceNote: healthcareGuidanceNote.trim(),
        proteinTargetGrams,
        fiberTargetGrams,
        ...thresholdPayload,
      });
      onSavedNoticeChange(
        'Saved. Food scans, thresholds, and Smart Kitchen recipes will now follow your age factor, preferences, and medical conditions.'
      );
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Could not save your nutrition profile.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProfile = async () => {
    setDeleting(true);
    setFormError(null);
    try {
      await removeNutritionProfile();
      setConfirmDeleteOpen(false);
      onSavedNoticeChange('Personal nutrition and medical data removed.');
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Could not delete nutrition profile.'
      );
    } finally {
      setDeleting(false);
    }
  };

  const lastUpdatedLabel = initialProfile?.updatedAt
    ? new Date(initialProfile.updatedAt).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : null;

  return (
    <AppShell>
      <form
        onSubmit={handleSave}
        noValidate
        className="max-w-4xl mx-auto space-y-6"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/profile"
              className="w-10 h-10 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition shrink-0"
              aria-label="Back to Profile"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-light-secondary dark:text-dark-secondary">
                Dietary & Medical Filters
                {lastUpdatedLabel ? ` · Updated ${lastUpdatedLabel}` : ''}
              </p>
              <h1 className="font-headline text-2xl sm:text-3xl font-bold truncate">
                Personal Nutrition
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasPasscode ? (
              <button
                type="button"
                onClick={onLockNow}
                className="min-h-[40px] px-3 py-2 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Lock</span>
              </button>
            ) : null}
            {nutritionDocExists ? (
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(true)}
                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-light-error/50 dark:border-dark-error/50 text-light-error dark:text-dark-error text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-light-error-container/30 transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Data</span>
              </button>
            ) : null}
          </div>
        </div>

        {/* Non-Medical Disclaimer Banner */}
        <section className="rounded-2xl bg-warning/10 border border-warning/30 p-4 flex items-start gap-3 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <ShieldAlert className="w-4 h-4 text-warning shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>Informational support only:</strong> Personal Nutrition is
            optional and used strictly to evaluate scanned foods and filter
            Smart Kitchen recipes. NutriScan never diagnoses conditions,
            prescribes medical diets, or replaces licensed medical advice.
          </p>
        </section>

        {/* Enable Toggle */}
        <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-headline font-semibold text-base">
              Strictly apply preferences & medical conditions in Smart Kitchen
            </h2>
            <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
              Blocks conflicting allergens, enforces dietary preferences, and
              tailors recipes to your medical conditions automatically.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Enable dietary and medical filtering"
            onClick={() => setEnabled((prev) => !prev)}
            className={`w-12 h-7 rounded-full p-1 transition-colors flex items-center shrink-0 cursor-pointer ${
              enabled
                ? 'justify-end bg-light-primary dark:bg-dark-primary'
                : 'justify-start bg-light-outline dark:bg-dark-outline'
            }`}
          >
            <span className="w-5 h-5 rounded-full bg-light-on-primary dark:bg-dark-on-primary" />
          </button>
        </section>

        {/* Age Factor (Life-Stage Suitability) */}
        <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <Calendar className="w-5 h-5 text-light-primary dark:text-dark-primary shrink-0 mt-0.5" />
              <div>
                <h2 className="font-headline font-semibold text-base">
                  Age Factor (Life-Stage Suitability)
                </h2>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                  Optional. Food suitability verdicts and Smart Kitchen recipes
                  adapt to your life stage. Minimum age is {MIN_USER_AGE} years
                  as stated in our{' '}
                  <Link
                    href="/legal/privacy"
                    className="font-semibold text-light-primary dark:text-dark-primary hover:underline"
                  >
                    Privacy Policy
                  </Link>
                  .
                </p>
              </div>
            </div>
            {ageBracket ? (
              <span className="px-2.5 py-1 rounded-lg bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container text-xs font-semibold shrink-0">
                {ageBracket.label}
              </span>
            ) : null}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end gap-3">
            <div className="space-y-1 flex-1 max-w-xs">
              <label
                htmlFor="user-age"
                className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
              >
                Your Age (years, min {MIN_USER_AGE})
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="user-age"
                  type="number"
                  min={MIN_USER_AGE}
                  max={MAX_USER_AGE}
                  step={1}
                  inputMode="numeric"
                  placeholder={`e.g. 28 (${MIN_USER_AGE}–${MAX_USER_AGE})`}
                  value={ageInput}
                  onChange={(e) => {
                    setAgeInput(e.target.value);
                    setFormError(null);
                  }}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm font-mono"
                />
                {ageInput ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAgeInput('');
                      setFormError(null);
                    }}
                    className="min-h-[42px] px-3 py-2 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs font-semibold hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer shrink-0"
                  >
                    Clear
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          {ageValidation.error ? (
            <p
              role="alert"
              className="text-xs text-light-error dark:text-dark-error font-medium"
            >
              {ageValidation.error}
            </p>
          ) : ageBracket ? (
            <p className="p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
              <strong className="text-light-on-surface dark:text-dark-on-surface">
                {ageBracket.label}:
              </strong>{' '}
              {ageBracket.summary}
            </p>
          ) : null}
        </section>

        {/* Medical Conditions Section (Full Width Highlight) */}
        <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 space-y-3.5">
          <div className="flex items-start gap-2.5">
            <HeartPulse className="w-5 h-5 text-light-primary dark:text-dark-primary shrink-0 mt-0.5" />
            <div>
              <h2 className="font-headline font-semibold text-base">
                Medical Conditions
              </h2>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                Every scanned food will tell you whether someone with these
                conditions should eat or limit it, and Smart Kitchen will only
                suggest compatible recipes.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {MEDICAL_CONDITION_PRESETS.map((cond) => {
              const active = medicalConditions.includes(cond);
              return (
                <button
                  key={cond}
                  type="button"
                  onClick={() =>
                    toggleInList(medicalConditions, setMedicalConditions, cond)
                  }
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                    active
                      ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                      : 'bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high'
                  }`}
                >
                  {cond}
                </button>
              );
            })}
            {medicalConditions
              .filter(
                (c) =>
                  !MEDICAL_CONDITION_PRESETS.includes(
                    c as (typeof MEDICAL_CONDITION_PRESETS)[number]
                  )
              )
              .map((custom) => (
                <span
                  key={custom}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary"
                >
                  {custom}
                  <button
                    type="button"
                    onClick={() =>
                      setMedicalConditions((prev) =>
                        prev.filter((x) => x !== custom)
                      )
                    }
                    aria-label={`Remove ${custom}`}
                    className="cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={conditionInput}
              onChange={(e) => setConditionInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCustomTag(
                    conditionInput,
                    medicalConditions,
                    setMedicalConditions,
                    () => setConditionInput('')
                  );
                }
              }}
              placeholder="Add custom condition (e.g. Fatty Liver, Anemia)..."
              aria-label="Add custom medical condition"
              className="flex-1 min-w-0 min-h-[42px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs"
            />
            <button
              type="button"
              onClick={() =>
                addCustomTag(
                  conditionInput,
                  medicalConditions,
                  setMedicalConditions,
                  () => setConditionInput('')
                )
              }
              className="min-h-[42px] px-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high text-xs font-semibold inline-flex items-center gap-1 transition cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>
        </section>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
          {/* Left Column: Allergies & Intolerances */}
          <div className="space-y-5 min-w-0">
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 space-y-3">
              <div>
                <h2 className="font-headline font-semibold text-base">
                  Allergies (Strict Exclusion)
                </h2>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Recipes containing matching ingredients or synonyms are
                  blocked automatically.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {COMMON_ALLERGENS.map((allergen) => {
                  const active = allergies.includes(allergen);
                  return (
                    <button
                      key={allergen}
                      type="button"
                      onClick={() =>
                        toggleInList(allergies, setAllergies, allergen)
                      }
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                        active
                          ? 'bg-light-error dark:bg-dark-error text-light-on-error dark:text-dark-on-error'
                          : 'bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high'
                      }`}
                    >
                      {allergen}
                    </button>
                  );
                })}
                {allergies
                  .filter((a) => !COMMON_ALLERGENS.includes(a))
                  .map((custom) => (
                    <span
                      key={custom}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-light-error dark:bg-dark-error text-light-on-error dark:text-dark-on-error"
                    >
                      {custom}
                      <button
                        type="button"
                        onClick={() =>
                          setAllergies((prev) =>
                            prev.filter((x) => x !== custom)
                          )
                        }
                        aria-label={`Remove ${custom}`}
                        className="cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={allergyInput}
                  onChange={(e) => setAllergyInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomTag(allergyInput, allergies, setAllergies, () =>
                        setAllergyInput('')
                      );
                    }
                  }}
                  placeholder="Add custom allergen..."
                  aria-label="Add custom allergen"
                  className="flex-1 min-w-0 min-h-[42px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs"
                />
                <button
                  type="button"
                  onClick={() =>
                    addCustomTag(allergyInput, allergies, setAllergies, () =>
                      setAllergyInput('')
                    )
                  }
                  className="min-h-[42px] px-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </section>

            {/* Intolerances */}
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 space-y-3">
              <h2 className="font-headline font-semibold text-base">
                Food Intolerances
              </h2>
              <div className="flex flex-wrap gap-2">
                {intolerances.length === 0 ? (
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    None added yet (for example: Lactose, Garlic, Histamine).
                  </p>
                ) : (
                  intolerances.map((item) => (
                    <span
                      key={item}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-warning/15 text-warning"
                    >
                      {item}
                      <button
                        type="button"
                        onClick={() =>
                          setIntolerances((prev) =>
                            prev.filter((x) => x !== item)
                          )
                        }
                        aria-label={`Remove ${item}`}
                        className="cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))
                )}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={intoleranceInput}
                  onChange={(e) => setIntoleranceInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomTag(
                        intoleranceInput,
                        intolerances,
                        setIntolerances,
                        () => setIntoleranceInput('')
                      );
                    }
                  }}
                  placeholder="Add intolerance (e.g. Lactose)..."
                  aria-label="Add food intolerance"
                  className="flex-1 min-w-0 min-h-[42px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs"
                />
                <button
                  type="button"
                  onClick={() =>
                    addCustomTag(
                      intoleranceInput,
                      intolerances,
                      setIntolerances,
                      () => setIntoleranceInput('')
                    )
                  }
                  className="min-h-[42px] px-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </section>
          </div>

          {/* Right Column: Preferences, Restrictions, Targets & Guidance Note */}
          <div className="space-y-5 min-w-0">
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 space-y-3">
              <h2 className="font-headline font-semibold text-base">
                Dietary Preferences
              </h2>
              <div className="flex flex-wrap gap-2">
                {DIETARY_OPTIONS.map((pref) => {
                  const active = dietaryPreferences.includes(pref);
                  return (
                    <button
                      key={pref}
                      type="button"
                      onClick={() =>
                        toggleInList(
                          dietaryPreferences,
                          setDietaryPreferences,
                          pref
                        )
                      }
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                        active
                          ? 'bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary'
                          : 'bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high'
                      }`}
                    >
                      {pref}
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 space-y-3">
              <h2 className="font-headline font-semibold text-base">
                Personal Dietary Restrictions
              </h2>
              <div className="flex flex-wrap gap-2">
                {RESTRICTION_PRESETS.map((r) => {
                  const active = customRestrictions.includes(r);
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() =>
                        toggleInList(
                          customRestrictions,
                          setCustomRestrictions,
                          r
                        )
                      }
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                        active
                          ? 'bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container'
                          : 'bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high'
                      }`}
                    >
                      {r}
                    </button>
                  );
                })}
                {customRestrictions
                  .filter((r) => !RESTRICTION_PRESETS.includes(r))
                  .map((custom) => (
                    <span
                      key={custom}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container"
                    >
                      {custom}
                      <button
                        type="button"
                        onClick={() =>
                          setCustomRestrictions((prev) =>
                            prev.filter((x) => x !== custom)
                          )
                        }
                        aria-label={`Remove ${custom}`}
                        className="cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={restrictionInput}
                  onChange={(e) => setRestrictionInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomTag(
                        restrictionInput,
                        customRestrictions,
                        setCustomRestrictions,
                        () => setRestrictionInput('')
                      );
                    }
                  }}
                  placeholder="Add custom restriction..."
                  aria-label="Add custom dietary restriction"
                  className="flex-1 min-w-0 min-h-[42px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs"
                />
                <button
                  type="button"
                  onClick={() =>
                    addCustomTag(
                      restrictionInput,
                      customRestrictions,
                      setCustomRestrictions,
                      () => setRestrictionInput('')
                    )
                  }
                  className="min-h-[42px] px-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </section>

            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 space-y-4">
              <h2 className="font-headline font-semibold text-base">
                Daily Targets & Healthcare Notes
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="protein-target"
                    className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                  >
                    Protein Target (g/day)
                  </label>
                  <input
                    id="protein-target"
                    type="number"
                    min={10}
                    max={400}
                    value={proteinTargetGrams}
                    onChange={(e) =>
                      setProteinTargetGrams(Number(e.target.value) || 75)
                    }
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="fiber-target"
                    className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                  >
                    Fiber Target (g/day)
                  </label>
                  <input
                    id="fiber-target"
                    type="number"
                    min={5}
                    max={120}
                    value={fiberTargetGrams}
                    onChange={(e) =>
                      setFiberTargetGrams(Number(e.target.value) || 28)
                    }
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="clinician-note"
                  className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  Healthcare-Professional Guidance Note (optional)
                </label>
                <textarea
                  id="clinician-note"
                  rows={3}
                  maxLength={500}
                  value={healthcareGuidanceNote}
                  onChange={(e) => setHealthcareGuidanceNote(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs leading-relaxed"
                />
              </div>
            </section>
          </div>
        </div>

        {/* Nutrition, Scan Confidence & Smart Kitchen Thresholds */}
        <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <SlidersHorizontal className="w-5 h-5 text-light-primary dark:text-dark-primary shrink-0 mt-0.5" />
              <div>
                <h2 className="font-headline font-semibold text-base">
                  Nutrition, Scan &amp; Kitchen Thresholds
                </h2>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                  Configure per-serving alert limits for scans and barcodes,
                  minimum visual scan confidence, and Smart Kitchen match cutoffs.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setMaxCaloriesPerServing(
                  DEFAULT_NUTRITION_THRESHOLDS.maxCaloriesPerServing
                );
                setMaxSugarGrams(DEFAULT_NUTRITION_THRESHOLDS.maxSugarGrams);
                setMaxCarbsGrams(DEFAULT_NUTRITION_THRESHOLDS.maxCarbsGrams);
                setMaxSodiumMg(DEFAULT_NUTRITION_THRESHOLDS.maxSodiumMg);
                setMaxSaturatedFatGrams(
                  DEFAULT_NUTRITION_THRESHOLDS.maxSaturatedFatGrams
                );
                setMinConfidenceThreshold(
                  DEFAULT_NUTRITION_THRESHOLDS.minConfidenceThreshold
                );
                setMinRecipeMatchScore(
                  DEFAULT_NUTRITION_THRESHOLDS.minRecipeMatchScore
                );
              }}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="max-calories"
                className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
              >
                Max Calories (kcal)
              </label>
              <input
                id="max-calories"
                type="number"
                min={THRESHOLD_BOUNDS.maxCaloriesPerServing.min}
                max={THRESHOLD_BOUNDS.maxCaloriesPerServing.max}
                value={maxCaloriesPerServing}
                onChange={(e) =>
                  setMaxCaloriesPerServing(
                    Number(e.target.value) ||
                      THRESHOLD_BOUNDS.maxCaloriesPerServing.default
                  )
                }
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm font-mono"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="max-sugar"
                className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
              >
                Max Sugar (g)
              </label>
              <input
                id="max-sugar"
                type="number"
                min={THRESHOLD_BOUNDS.maxSugarGrams.min}
                max={THRESHOLD_BOUNDS.maxSugarGrams.max}
                value={maxSugarGrams}
                onChange={(e) =>
                  setMaxSugarGrams(
                    Number(e.target.value) ||
                      THRESHOLD_BOUNDS.maxSugarGrams.default
                  )
                }
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm font-mono"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="max-carbs"
                className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
              >
                Max Carbs (g)
              </label>
              <input
                id="max-carbs"
                type="number"
                min={THRESHOLD_BOUNDS.maxCarbsGrams.min}
                max={THRESHOLD_BOUNDS.maxCarbsGrams.max}
                value={maxCarbsGrams}
                onChange={(e) =>
                  setMaxCarbsGrams(
                    Number(e.target.value) ||
                      THRESHOLD_BOUNDS.maxCarbsGrams.default
                  )
                }
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm font-mono"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="max-sodium"
                className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
              >
                Max Sodium (mg)
              </label>
              <input
                id="max-sodium"
                type="number"
                min={THRESHOLD_BOUNDS.maxSodiumMg.min}
                max={THRESHOLD_BOUNDS.maxSodiumMg.max}
                value={maxSodiumMg}
                onChange={(e) =>
                  setMaxSodiumMg(
                    Number(e.target.value) ||
                      THRESHOLD_BOUNDS.maxSodiumMg.default
                  )
                }
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm font-mono"
              />
            </div>

            <div className="space-y-1 col-span-2 sm:col-span-1">
              <label
                htmlFor="max-sat-fat"
                className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
              >
                Max Sat. Fat (g)
              </label>
              <input
                id="max-sat-fat"
                type="number"
                min={THRESHOLD_BOUNDS.maxSaturatedFatGrams.min}
                max={THRESHOLD_BOUNDS.maxSaturatedFatGrams.max}
                value={maxSaturatedFatGrams}
                onChange={(e) =>
                  setMaxSaturatedFatGrams(
                    Number(e.target.value) ||
                      THRESHOLD_BOUNDS.maxSaturatedFatGrams.default
                  )
                }
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
            <div className="p-4 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="min-confidence-threshold"
                  className="text-xs font-semibold"
                >
                  Minimum Scan Confidence Threshold
                </label>
                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container tabular-nums">
                  {minConfidenceThreshold}%
                </span>
              </div>
              <input
                id="min-confidence-threshold"
                type="range"
                min={THRESHOLD_BOUNDS.minConfidenceThreshold.min}
                max={THRESHOLD_BOUNDS.minConfidenceThreshold.max}
                step={5}
                value={minConfidenceThreshold}
                onChange={(e) =>
                  setMinConfidenceThreshold(Number(e.target.value))
                }
                className="w-full h-2 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high accent-light-primary dark:accent-dark-primary cursor-pointer"
              />
              <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                Scans below {minConfidenceThreshold}% confidence are
                automatically flagged &ldquo;Inspect carefully&rdquo; before
                Smart Kitchen use.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="min-recipe-match-threshold"
                  className="text-xs font-semibold"
                >
                  Minimum Kitchen Match Threshold
                </label>
                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container tabular-nums">
                  {minRecipeMatchScore}%
                </span>
              </div>
              <input
                id="min-recipe-match-threshold"
                type="range"
                min={THRESHOLD_BOUNDS.minRecipeMatchScore.min}
                max={THRESHOLD_BOUNDS.minRecipeMatchScore.max}
                step={5}
                value={minRecipeMatchScore}
                onChange={(e) =>
                  setMinRecipeMatchScore(Number(e.target.value))
                }
                className="w-full h-2 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high accent-light-primary dark:accent-dark-primary cursor-pointer"
              />
              <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                Smart Kitchen defaults to hiding recipes scoring below{' '}
                {minRecipeMatchScore}% combined Health &amp; Taste match.
              </p>
            </div>
          </div>
        </section>

        {/* Form Error / Success Feedback */}
        {formError ? (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-light-error-container/75 dark:bg-dark-error-container/75 text-light-on-error-container dark:text-dark-on-error-container text-xs flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        ) : null}

        {savedNotice ? (
          <div
            role="status"
            className="p-3.5 rounded-xl bg-success/12 border border-success/30 text-success text-xs flex items-start gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{savedNotice}</span>
          </div>
        ) : null}

        {/* Save Bar */}
        <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[48px] px-6 py-3 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold inline-flex items-center gap-2 hover:opacity-95 transition cursor-pointer disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>Save Nutrition & Medical Profile</span>
          </button>
        </div>
      </form>

      <ConfirmModal
        open={confirmDeleteOpen}
        title="Delete personal nutrition data?"
        description="This permanently deletes your saved allergies, intolerances, dietary preferences, and medical conditions from your NutriScan account."
        confirmLabel="Delete Data"
        destructive
        loading={deleting}
        onConfirm={handleDeleteProfile}
        onCancel={() => setConfirmDeleteOpen(false)}
      />
    </AppShell>
  );
}
