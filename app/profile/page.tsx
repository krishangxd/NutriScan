'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Check,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  HeartPulse,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Moon,
  Phone,
  Sun,
  Trash2,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ConfirmModal } from '@/components/ConfirmModal';
import { useNutriScan } from '@/components/NutriScanProvider';
import {
  clearPrivacyPasscode,
  hasPrivacyPasscode,
  setPrivacyPasscode,
} from '@/src/lib/privacy-passcode';
import {
  SITE_CONTACT_EMAIL,
  SITE_CONTACT_PHONE_DISPLAY,
  SITE_CONTACT_PHONE_HREF,
} from '@/src/lib/utm';

export default function ProfileSettingsPage() {
  const {
    firebaseUser,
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
  const [nameSuccess, setNameSuccess] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  // Local privacy passcode state (protects sensitive medical/nutrition data on shared devices)
  const [passcodeEnabled, setPasscodeEnabled] = useState<boolean>(() =>
    hasPrivacyPasscode()
  );
  const [newPasscode, setNewPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [passcodeError, setPasscodeError] = useState<string | null>(null);
  const [passcodeSuccess, setPasscodeSuccess] = useState<string | null>(null);
  const [savingPasscode, setSavingPasscode] = useState(false);
  const [removePasscodeModal, setRemovePasscodeModal] = useState(false);

  const [copiedEmail, setCopiedEmail] = useState(false);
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
    setNameError(null);
    setNameSuccess(null);

    const trimmed = displayName.trim();
    if (trimmed.length < 2) {
      setNameError('Display name must be at least 2 characters.');
      return;
    }

    setSavingName(true);
    try {
      await updateSettings({ displayName: trimmed });
      setNameDraft(null);
      setNameSuccess('Display name updated.');
      setTimeout(() => setNameSuccess(null), 2500);
    } catch (err) {
      setNameError(
        err instanceof Error ? err.message : 'Could not update display name.'
      );
    } finally {
      setSavingName(false);
    }
  };

  const handleSavePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasscodeError(null);
    setPasscodeSuccess(null);

    const trimmed = newPasscode.trim();
    if (trimmed.length < 4 || trimmed.length > 20) {
      setPasscodeError('Passcode must be between 4 and 20 characters.');
      return;
    }

    setSavingPasscode(true);
    try {
      await setPrivacyPasscode(trimmed);
      setPasscodeEnabled(true);
      setNewPasscode('');
      setPasscodeSuccess(
        'Local privacy passcode saved. Personal Nutrition will prompt for it in new sessions.'
      );
    } catch {
      setPasscodeError('Unable to save local privacy passcode in this browser.');
    } finally {
      setSavingPasscode(false);
    }
  };

  const handleRemovePasscode = () => {
    clearPrivacyPasscode();
    setPasscodeEnabled(false);
    setRemovePasscodeModal(false);
    setPasscodeSuccess('Local privacy passcode removed.');
  };

  const handleCopySupportEmail = async () => {
    try {
      await navigator.clipboard.writeText(SITE_CONTACT_EMAIL);
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 1800);
    } catch {
      // Clipboard may be restricted
    }
  };

  const handleClearAll = async () => {
    setClearing(true);
    try {
      await clearAccountData();
      clearPrivacyPasscode();
      setPasscodeEnabled(false);
      setClearModalOpen(false);
    } finally {
      setClearing(false);
    }
  };

  const medicalCount = nutritionProfile?.medicalConditions?.length ?? 0;
  const allergyCount = nutritionProfile?.allergies?.length ?? 0;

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
          {/* Left Column: Account Card, Personal Nutrition, Privacy Passcode, Support */}
          <div className="lg:col-span-6 space-y-5 min-w-0">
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
                    {firebaseUser?.isAnonymous
                      ? 'Guest session · Sign out to create an Email or Google account'
                      : privateInfo?.email || 'Signed in to NutriScan'}
                  </p>
                </div>
              </div>

              <form onSubmit={handleSaveName} className="space-y-2.5 pt-1" noValidate>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => {
                      setNameDraft(e.target.value);
                      setNameError(null);
                    }}
                    aria-label="Display name"
                    className="flex-1 min-w-0 min-h-[42px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={savingName}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-95 transition cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {savingName ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : nameSuccess ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : null}
                    <span>{nameSuccess ? 'Saved' : 'Update'}</span>
                  </button>
                </div>
                {nameError ? (
                  <p role="alert" className="text-xs text-light-error dark:text-dark-error">
                    {nameError}
                  </p>
                ) : null}
                {nameSuccess ? (
                  <p role="status" className="text-xs text-success">
                    {nameSuccess}
                  </p>
                ) : null}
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
                    Personal Nutrition & Medical Conditions
                  </p>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                    {nutritionProfile?.enabled
                      ? `${medicalCount} condition(s) · ${allergyCount} allergen guard(s) active`
                      : 'Optional · Configure conditions & dietary filters'}
                  </p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0" />
            </Link>

            {/* Local Privacy Passcode with Password Visibility Toggle */}
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 space-y-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Lock className="w-4 h-4 text-light-primary dark:text-dark-primary shrink-0 mt-0.5" />
                  <div>
                    <h2 className="font-headline font-semibold text-base">
                      Local Privacy Passcode
                    </h2>
                    <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                      Optionally lock your Personal Nutrition & medical conditions page on shared devices.
                    </p>
                  </div>
                </div>
                {passcodeEnabled ? (
                  <button
                    type="button"
                    onClick={() => setRemovePasscodeModal(true)}
                    className="text-xs font-semibold text-light-error dark:text-dark-error hover:underline shrink-0 cursor-pointer"
                  >
                    Remove
                  </button>
                ) : null}
              </div>

              <form onSubmit={handleSavePasscode} className="space-y-2.5" noValidate>
                <div className="flex gap-2">
                  <div className="relative flex-1 min-w-0">
                    <input
                      type={showPasscode ? 'text' : 'password'}
                      value={newPasscode}
                      onChange={(e) => {
                        setNewPasscode(e.target.value);
                        setPasscodeError(null);
                      }}
                      placeholder={
                        passcodeEnabled
                          ? 'Enter new passcode to update'
                          : 'Set 4–20 character passcode'
                      }
                      aria-label="Local privacy passcode"
                      autoComplete="new-password"
                      className="w-full min-h-[42px] pl-3.5 pr-10 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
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
                  <button
                    type="submit"
                    disabled={savingPasscode}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-xs font-semibold hover:opacity-95 transition cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {savingPasscode ? 'Saving...' : passcodeEnabled ? 'Update' : 'Enable'}
                  </button>
                </div>

                {passcodeError ? (
                  <p role="alert" className="text-xs text-light-error dark:text-dark-error">
                    {passcodeError}
                  </p>
                ) : null}
                {passcodeSuccess ? (
                  <p role="status" className="text-xs text-success">
                    {passcodeSuccess}
                  </p>
                ) : null}
              </form>
            </section>

            {/* Support Contact */}
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 space-y-3">
              <h2 className="font-headline font-semibold text-base">
                Direct Support
              </h2>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container">
                  <a
                    href={`mailto:${SITE_CONTACT_EMAIL}`}
                    className="inline-flex items-center gap-1.5 font-medium hover:underline"
                  >
                    <Mail className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary" />
                    <span>{SITE_CONTACT_EMAIL}</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopySupportEmail()}
                    aria-label="Copy support email"
                    className="p-1 rounded hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high cursor-pointer"
                  >
                    {copiedEmail ? (
                      <Check className="w-3.5 h-3.5 text-success" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
                <a
                  href={SITE_CONTACT_PHONE_HREF}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container font-medium hover:underline"
                >
                  <Phone className="w-3.5 h-3.5 text-light-primary dark:text-dark-primary" />
                  <span>{SITE_CONTACT_PHONE_DISPLAY}</span>
                </a>
              </div>
            </section>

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

          {/* Right Column: App Settings, Expandable FAQ, Data Controls */}
          <div className="lg:col-span-6 space-y-5 min-w-0">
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
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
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

            {/* Expandable FAQ */}
            <section className="space-y-2.5">
              <h2 className="font-headline font-semibold text-base">
                Frequently Asked Questions
              </h2>
              <details className="rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-4">
                <summary className="text-sm font-semibold cursor-pointer">
                  How accurate are medical condition checks and nutrient estimates?
                </summary>
                <p className="mt-2 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                  Nutrient figures are standard-serving approximations and
                  medical suitability verdicts are informational guidance. They
                  help flag key considerations (such as added sugar, sodium,
                  gluten, or purines) but never replace a physician or
                  registered dietitian.
                </p>
              </details>
              <details className="rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-4">
                <summary className="text-sm font-semibold cursor-pointer">
                  Does Smart Kitchen strictly follow my preferences and medical conditions?
                </summary>
                <p className="mt-2 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                  Yes. When your Personal Nutrition profile is enabled, Smart
                  Kitchen passes your dietary preferences, allergens,
                  intolerances, and medical conditions into recipe generation
                  and runs deterministic compatibility checks to block
                  conflicting recipes.
                </p>
              </details>
              <details className="rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-4">
                <summary className="text-sm font-semibold cursor-pointer">
                  Does NutriScan guarantee food safety from a photograph?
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
                  How can I print or share a food scan report or recipe?
                </summary>
                <p className="mt-2 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                  Open any Food Analysis report or Smart Kitchen recipe and use
                  the Copy or Print button at the top right. Print stylesheets
                  automatically format the page cleanly for paper or PDF.
                </p>
              </details>
            </section>

            {/* Legal, Unsubscribe & Data Deletion Rights */}
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 space-y-3">
              <h2 className="font-headline font-semibold text-base">
                Legal, Privacy &amp; Data Rights
              </h2>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Review our transparent policies, manage email preferences, or submit a full account
                and data deletion request anytime.
              </p>
              <div className="flex flex-wrap gap-2 text-xs">
                <Link
                  href="/legal/privacy"
                  className="px-3 py-1.5 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high font-medium transition"
                >
                  Privacy Policy
                </Link>
                <Link
                  href="/legal/terms"
                  className="px-3 py-1.5 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high font-medium transition"
                >
                  Terms of Service
                </Link>
                <Link
                  href="/legal/cookies"
                  className="px-3 py-1.5 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high font-medium transition"
                >
                  Cookie Policy
                </Link>
                <Link
                  href="/legal/refund"
                  className="px-3 py-1.5 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high font-medium transition"
                >
                  Refund Policy
                </Link>
                <Link
                  href="/legal/compliance"
                  className="px-3 py-1.5 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high font-medium transition"
                >
                  SDK Audit &amp; Licenses
                </Link>
                <Link
                  href="/unsubscribe"
                  className="px-3 py-1.5 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high font-medium transition"
                >
                  Email Unsubscribe
                </Link>
              </div>
            </section>

            {/* Clear Data & Permanent Data Deletion */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setClearModalOpen(true)}
                className="min-h-[46px] px-4 py-3 rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                <span>Clear Pantry &amp; Scans</span>
              </button>
              <Link
                href="/data-deletion"
                className="min-h-[46px] px-4 py-3 rounded-2xl border border-light-error/55 dark:border-dark-error/55 text-light-error dark:text-dark-error text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-light-error-container/30 transition"
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                <span>Data Deletion Request</span>
              </Link>
            </div>
          </div>
        </div>
      </div>

      <ConfirmModal
        open={clearModalOpen}
        title="Clear all NutriScan data?"
        description="This permanently removes your food inventory, scan history, saved recipes, cooking sessions, personal nutrition profile, and local scan photos. Your Google account remains signed in."
        confirmLabel="Clear Data"
        destructive
        loading={clearing}
        onConfirm={handleClearAll}
        onCancel={() => setClearModalOpen(false)}
      />

      <ConfirmModal
        open={removePasscodeModal}
        title="Remove local privacy passcode?"
        description="Personal Nutrition and your saved medical conditions will open directly without asking for a passcode on this browser."
        confirmLabel="Remove Passcode"
        destructive
        onConfirm={handleRemovePasscode}
        onCancel={() => setRemovePasscodeModal(false)}
      />
    </AppShell>
  );
}
