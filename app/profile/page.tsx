'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Check,
  ChevronRight,
  HeartPulse,
  Loader2,
  LogOut,
  Moon,
  Sun,
  Trash2,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useNutriScan } from '@/components/NutriScanProvider';

export default function ProfileSettingsPage() {
  const {
    account,
    privateInfo,
    nutritionProfile,
    theme,
    updateSettings,
    toggleTheme,
    signOutUser,
    clearAccountData,
  } = useNutriScan();

  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [savedName, setSavedName] = useState(false);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearing, setClearing] = useState(false);

  const displayName = nameDraft ?? account?.displayName ?? '';

  const initials = (account?.displayName || privateInfo?.email || 'N')
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) return;
    setSavingName(true);
    try {
      await updateSettings({ displayName: displayName.trim() });
      setNameDraft(null);
      setSavedName(true);
      setTimeout(() => setSavedName(false), 2000);
    } finally {
      setSavingName(false);
    }
  };

  const handleClearAll = async () => {
    setClearing(true);
    try {
      await clearAccountData();
      setClearModalOpen(false);
    } finally {
      setClearing(false);
    }
  };

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto space-y-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-light-secondary dark:text-dark-secondary">
            Account & Preferences
          </p>
          <h1 className="font-headline text-3xl font-bold tracking-tight">
            Profile & Settings
          </h1>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Account Card & Personal Nutrition */}
          <div className="lg:col-span-6 space-y-5">
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 space-y-4">
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-full overflow-hidden bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container flex items-center justify-center font-headline text-xl font-bold shrink-0">
                  {privateInfo?.photoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={privateInfo.photoUrl}
                      alt={account?.displayName || 'Account avatar'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span>{initials}</span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="font-headline text-lg font-bold truncate">
                    {account?.displayName || 'NutriScan User'}
                  </h2>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                    {privateInfo?.email || 'Authenticated with Google'}
                  </p>
                </div>
              </div>

              <form onSubmit={handleSaveName} className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setNameDraft(e.target.value)}
                  aria-label="Display name"
                  placeholder="Display name"
                  className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                />
                <button
                  type="submit"
                  disabled={savingName}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {savingName ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : savedName ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : null}
                  <span>{savedName ? 'Saved' : 'Update'}</span>
                </button>
              </form>
            </section>

            {/* Personal Nutrition Link */}
            <Link
              href="/nutrition"
              className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 flex items-center justify-between gap-4 hover:border-light-primary/40 transition"
            >
              <div className="flex items-center gap-3.5 min-w-0">
                <span className="w-11 h-11 rounded-2xl bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container flex items-center justify-center shrink-0">
                  <HeartPulse className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <p className="font-headline font-semibold text-base">
                    Personal Nutrition
                  </p>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                    {nutritionProfile?.enabled
                      ? `Enabled · ${nutritionProfile.allergies.length} allergen guard(s)`
                      : 'Optional · Currently off'}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0" />
            </Link>

            {/* Sign Out */}
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="w-full min-h-[46px] px-5 py-3 rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out of NutriScan</span>
            </button>
          </div>

          {/* Right Column: App Settings, FAQ, Data Controls */}
          <div className="lg:col-span-6 space-y-5">
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 space-y-4">
              <h2 className="font-headline font-semibold text-base">
                Privacy & App Settings
              </h2>

              <label className="flex items-center justify-between gap-3 cursor-pointer min-h-[36px]">
                <div>
                  <span className="text-sm font-medium block">
                    Keep scan photos on device only
                  </span>
                  <span className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Full images stay in local browser storage; only structured
                    assessments sync to your account.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={account?.keepPhotosLocal ?? true}
                  onChange={(e) =>
                    void updateSettings({ keepPhotosLocal: e.target.checked })
                  }
                  className="w-4 h-4 accent-light-primary dark:accent-dark-primary cursor-pointer shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer min-h-[36px]">
                <span className="text-sm font-medium">
                  Freshness reminder nudges
                </span>
                <input
                  type="checkbox"
                  checked={account?.freshnessReminders ?? true}
                  onChange={(e) =>
                    void updateSettings({
                      freshnessReminders: e.target.checked,
                    })
                  }
                  className="w-4 h-4 accent-light-primary dark:accent-dark-primary cursor-pointer shrink-0"
                />
              </label>

              <label className="flex items-center justify-between gap-3 cursor-pointer min-h-[36px]">
                <span className="text-sm font-medium">
                  Metric units (grams, °C)
                </span>
                <input
                  type="checkbox"
                  checked={account?.metricUnits ?? true}
                  onChange={(e) =>
                    void updateSettings({ metricUnits: e.target.checked })
                  }
                  className="w-4 h-4 accent-light-primary dark:accent-dark-primary cursor-pointer shrink-0"
                />
              </label>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-light-outline-variant/35 dark:border-dark-outline-variant/35">
                <span className="text-sm font-medium">Appearance</span>
                <button
                  type="button"
                  onClick={() => void toggleTheme()}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {theme === 'dark' ? (
                    <>
                      <Sun className="w-3.5 h-3.5" />
                      <span>Switch to Light</span>
                    </>
                  ) : (
                    <>
                      <Moon className="w-3.5 h-3.5" />
                      <span>Switch to Dark</span>
                    </>
                  )}
                </button>
              </div>
            </section>

            {/* FAQ */}
            <section className="space-y-2.5">
              <h2 className="font-headline font-semibold text-base">
                Frequently Asked Questions
              </h2>
              <details className="rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-4">
                <summary className="text-sm font-semibold cursor-pointer">
                  Does NutriScan guarantee food safety?
                </summary>
                <p className="mt-2 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                  No. NutriScan always separates visible surface condition,
                  estimated freshness windows, and actual food safety. An
                  ordinary photograph cannot detect invisible pathogens or
                  internal spoilage. Always rely on smell, texture, and safe
                  storage history.
                </p>
              </details>
              <details className="rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-4">
                <summary className="text-sm font-semibold cursor-pointer">
                  How does Smart Kitchen protect against spoiled ingredients or
                  allergens?
                </summary>
                <p className="mt-2 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                  Smart Kitchen only pulls inventory items independently
                  assessed as suitable for use and runs deterministic allergen
                  synonym checks whenever your Personal Nutrition profile is
                  active.
                </p>
              </details>
            </section>

            {/* Clear Account Data */}
            <button
              type="button"
              onClick={() => setClearModalOpen(true)}
              className="w-full min-h-[46px] px-5 py-3 rounded-2xl border border-light-error/55 dark:border-dark-error/55 text-light-error dark:text-dark-error text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-light-error-container/30 transition cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Clear My Account Data</span>
            </button>
          </div>
        </div>
      </div>

      {/* Clear Account Data Confirmation Modal */}
      {clearModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-data-title"
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-6 space-y-4 shadow-xl">
            <h2
              id="clear-data-title"
              className="font-headline text-lg font-bold"
            >
              Clear all NutriScan data?
            </h2>
            <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
              This permanently removes your food inventory, scan history, saved
              recipes, cooking sessions, personal nutrition profile, and local
              scan photos. Your Google account remains signed in.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setClearModalOpen(false)}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant text-sm font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={clearing}
                onClick={() => void handleClearAll()}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-light-error dark:bg-dark-error text-light-on-error dark:text-dark-on-error text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {clearing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : null}
                <span>Clear Data</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
