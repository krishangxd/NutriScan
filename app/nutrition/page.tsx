'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useNutriScan } from '@/components/NutriScanProvider';
import type { NutriNutritionProfile } from '@/src/lib/types';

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

  const profileKey = `${nutritionDocExists ? 'saved' : 'default'}-${nutritionProfile?.updatedAt || 'init'}`;

  return (
    <PersonalNutritionForm
      key={profileKey}
      initialProfile={nutritionProfile}
      nutritionDocExists={nutritionDocExists}
      saveNutritionProfile={saveNutritionProfile}
      removeNutritionProfile={removeNutritionProfile}
    />
  );
}

function PersonalNutritionForm({
  initialProfile,
  nutritionDocExists,
  saveNutritionProfile,
  removeNutritionProfile,
}: {
  initialProfile: NutriNutritionProfile | null;
  nutritionDocExists: boolean;
  saveNutritionProfile: (
    input: Omit<NutriNutritionProfile, 'ownerId' | 'createdAt' | 'updatedAt'>
  ) => Promise<NutriNutritionProfile>;
  removeNutritionProfile: () => Promise<void>;
}) {
  const [enabled, setEnabled] = useState(initialProfile?.enabled ?? false);
  const [allergies, setAllergies] = useState<string[]>(
    initialProfile?.allergies ?? []
  );
  const [intolerances, setIntolerances] = useState<string[]>(
    initialProfile?.intolerances ?? []
  );
  const [dietaryPreferences, setDietaryPreferences] = useState<string[]>(
    initialProfile?.dietaryPreferences ?? []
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

  const [allergyInput, setAllergyInput] = useState('');
  const [intoleranceInput, setIntoleranceInput] = useState('');
  const [restrictionInput, setRestrictionInput] = useState('');

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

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
    clearInput: () => void
  ) => {
    const clean = value.trim();
    if (!clean) return;
    if (!list.some((i) => i.toLowerCase() === clean.toLowerCase())) {
      setter([...list, clean]);
    }
    clearInput();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveNutritionProfile({
        enabled,
        allergies,
        intolerances,
        dietaryPreferences,
        customRestrictions,
        healthcareGuidanceNote: healthcareGuidanceNote.trim(),
        proteinTargetGrams,
        fiberTargetGrams,
      });
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProfile = async () => {
    setDeleting(true);
    try {
      await removeNutritionProfile();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <AppShell>
      <form onSubmit={handleSave} className="max-w-4xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/profile"
              className="w-10 h-10 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition"
              aria-label="Back to Profile"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-light-secondary dark:text-dark-secondary">
                Optional Dietary Controls
              </p>
              <h1 className="font-headline text-2xl sm:text-3xl font-bold">
                Personal Nutrition
              </h1>
            </div>
          </div>

          {nutritionDocExists ? (
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleDeleteProfile()}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-light-error/50 dark:border-dark-error/50 text-light-error dark:text-dark-error text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-light-error-container/30 cursor-pointer disabled:opacity-50"
            >
              {deleting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Trash2 className="w-3.5 h-3.5" />
              )}
              <span>Delete Nutrition Data</span>
            </button>
          ) : null}
        </div>

        {/* Non-Medical Disclaimer Banner */}
        <section className="rounded-2xl bg-warning/10 border border-warning/30 p-4 flex items-start gap-3 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <ShieldAlert className="w-4 h-4 text-warning shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>Informational support only:</strong> Personal Nutrition is
            completely optional — NutriScan works fully without collecting any
            dietary or health information. NutriScan never diagnoses medical
            conditions, prescribes medical diets, or advises changing
            medications. Always follow your licensed healthcare professional and
            verify packaged labels for cross-contact allergens.
          </p>
        </section>

        {/* Enable Toggle */}
        <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-headline font-semibold text-base">
              Apply dietary profile in Smart Kitchen
            </h2>
            <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
              Enables deterministic allergen exclusion, cross-contact notices,
              and preference matching on every recipe.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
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

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
          {/* Left Column: Allergies & Intolerances */}
          <div className="space-y-5">
            {/* Allergies */}
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 space-y-3">
              <div>
                <h2 className="font-headline font-semibold text-base">
                  Allergies (Strict Exclusion)
                </h2>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Recipes containing matching ingredients or synonyms are
                  deterministically blocked.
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
                          : 'bg-light-surface-container dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface'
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
                  placeholder="Add custom allergen..."
                  className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs"
                />
                <button
                  type="button"
                  onClick={() =>
                    addCustomTag(allergyInput, allergies, setAllergies, () =>
                      setAllergyInput('')
                    )
                  }
                  className="min-h-[42px] px-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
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
                    None added yet (e.g. Lactose, Garlic, Histamine).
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
                  placeholder="Add intolerance (e.g. Lactose)..."
                  className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs"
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
                  className="min-h-[42px] px-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </section>
          </div>

          {/* Right Column: Preferences, Restrictions, Targets & Guidance Note */}
          <div className="space-y-5">
            {/* Dietary Preferences */}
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
                          : 'bg-light-surface-container dark:bg-dark-surface-container'
                      }`}
                    >
                      {pref}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* User-Entered Restrictions */}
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
                          : 'bg-light-surface-container dark:bg-dark-surface-container'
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
                  placeholder="Add custom restriction..."
                  className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs"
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
                  className="min-h-[42px] px-3.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </section>

            {/* Macro Targets & Clinician Note */}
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
                  placeholder="Optional notes from your dietitian or clinician (e.g., prefer low-sodium broths, avoid grapefruit)."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs leading-relaxed"
                />
              </div>
            </section>
          </div>
        </div>

        {/* Save Bar */}
        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          {savedNotice ? (
            <span className="text-xs font-semibold text-success inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              <span>Personal nutrition profile saved</span>
            </span>
          ) : null}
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
            <span>Save Nutrition Profile</span>
          </button>
        </div>
      </form>
    </AppShell>
  );
}
