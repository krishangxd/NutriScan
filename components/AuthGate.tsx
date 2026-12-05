'use client';

import React, { useState } from 'react';
import {
  CheckCircle2,
  ChefHat,
  HeartPulse,
  Leaf,
  Loader2,
  Package,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useNutriScan } from './NutriScanProvider';

export function AuthGate({ children }: { children: React.ReactNode }) {
  const {
    firebaseUser,
    authLoading,
    dataLoading,
    authError,
    account,
    signInWithGoogle,
    refreshWorkspace,
    completeOnboarding,
    signOutUser,
  } = useNutriScan();

  const [signingIn, setSigningIn] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [acknowledgedSafety, setAcknowledgedSafety] = useState(false);
  const [savingOnboarding, setSavingOnboarding] = useState(false);
  const [onboardingError, setOnboardingError] = useState<string | null>(null);

  if (authLoading || (firebaseUser && dataLoading && !account)) {
    return (
      <div className="min-h-screen bg-light-surface dark:bg-dark-surface flex flex-col items-center justify-center p-6 text-light-on-surface dark:text-dark-on-surface">
        <div className="w-12 h-12 rounded-2xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center mb-4">
          <Leaf className="w-6 h-6" />
        </div>
        <div className="flex items-center gap-2 text-sm font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading NutriScan...</span>
        </div>
      </div>
    );
  }

  // Unauthenticated state
  if (!firebaseUser) {
    const handleSignIn = async () => {
      setSigningIn(true);
      try {
        await signInWithGoogle();
      } finally {
        setSigningIn(false);
      }
    };

    return (
      <div className="min-h-screen bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface flex flex-col justify-center px-5 py-10">
        <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Brand Editorial Column */}
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2.5">
              <span className="w-10 h-10 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center shadow-sm">
                <Leaf className="w-5 h-5" />
              </span>
              <span className="font-headline font-bold text-2xl tracking-tight text-light-primary dark:text-dark-primary">
                NutriScan
              </span>
            </div>

            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-light-secondary dark:text-dark-secondary">
                Your food. Your health. Your intelligence.
              </p>
              <h1 className="font-headline text-4xl sm:text-5xl font-bold tracking-tight leading-[1.08]">
                Understand your food, waste less, and cook smarter.
              </h1>
              <p className="text-base sm:text-lg text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-xl leading-relaxed">
                NutriScan connects visual food inspection, personal inventory
                tracking, waste-aware Smart Kitchen recipes, and optional
                dietary guidance in one calm, private workspace.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2">
              <div className="p-4 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                <div className="flex items-center gap-2.5 mb-1.5">
                  <ScanLine className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                  <span className="font-semibold text-sm">Food Intelligence</span>
                </div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                  Transparent visual checks with confidence scores and clear
                  safety boundaries.
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                <div className="flex items-center gap-2.5 mb-1.5">
                  <Package className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                  <span className="font-semibold text-sm">My Food</span>
                </div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                  Track your real pantry, storage dates, and freshness scans over
                  time.
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                <div className="flex items-center gap-2.5 mb-1.5">
                  <ChefHat className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                  <span className="font-semibold text-sm">Smart Kitchen</span>
                </div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                  Independent Health and Taste priority sliders tailored to what
                  you own.
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                <div className="flex items-center gap-2.5 mb-1.5">
                  <HeartPulse className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                  <span className="font-semibold text-sm">
                    Personal Nutrition
                  </span>
                </div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                  Optional allergen exclusions, cross-contact alerts, and macro
                  estimates.
                </p>
              </div>
            </div>
          </div>

          {/* Sign-In Card */}
          <div className="lg:col-span-5">
            <div className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-7 sm:p-8 shadow-sm space-y-6">
              <div>
                <h2 className="font-headline text-2xl font-bold">
                  Sign in to NutriScan
                </h2>
                <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1.5">
                  Your inventory, scan history, saved recipes, and optional
                  nutrition profile stay private to your account.
                </p>
              </div>

              {authError ? (
                <div className="p-3.5 rounded-xl bg-light-error-container/70 dark:bg-dark-error-container/70 text-light-on-error-container dark:text-dark-on-error-container text-sm flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              ) : null}

              <button
                type="button"
                onClick={handleSignIn}
                disabled={signingIn}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm flex items-center justify-center gap-3 hover:opacity-95 active:scale-[0.99] transition disabled:opacity-60 cursor-pointer"
              >
                {signingIn ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="currentColor"
                      d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.48-1.74 4.35-5.27 4.35-3.17 0-5.76-2.63-5.76-5.87s2.59-5.87 5.76-5.87c1.81 0 3.02.77 3.71 1.44l2.53-2.44C16.78 4.18 14.68 3.25 12.17 3.25c-4.96 0-8.98 4.02-8.98 8.98s4.02 8.98 8.98 8.98c5.18 0 8.62-3.64 8.62-8.77 0-.59-.06-1.04-.14-1.34z"
                    />
                  </svg>
                )}
                <span>
                  {signingIn ? 'Connecting...' : 'Continue with Google'}
                </span>
              </button>

              <div className="pt-4 border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40 space-y-2.5 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <div className="flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-success shrink-0 mt-0.5" />
                  <span>
                    Personal nutrition details are completely optional and never
                    used for advertising.
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-success shrink-0 mt-0.5" />
                  <span>
                    Visual food assessments never substitute for safe food
                    handling or medical advice.
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Session failed to initialize after Firebase sign-in
  if (!account) {
    return (
      <div className="min-h-screen bg-light-surface dark:bg-dark-surface flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-light-error dark:text-dark-error">
            <ShieldAlert className="w-5 h-5" />
            <h2 className="font-headline font-semibold text-lg">
              Account Connection Issue
            </h2>
          </div>
          <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {authError ||
              'We could not load your NutriScan workspace right now.'}
          </p>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void refreshWorkspace()}
              className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold cursor-pointer"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant text-sm font-medium cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // First-time Onboarding Gate
  if (!account.onboardingCompleted) {
    const defaultName =
      displayName || account.displayName || firebaseUser.displayName || '';

    const handleFinishOnboarding = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!acknowledgedSafety) {
        setOnboardingError(
          'Please confirm you understand the food-safety distinction before continuing.'
        );
        return;
      }
      setSavingOnboarding(true);
      setOnboardingError(null);
      try {
        await completeOnboarding(defaultName);
      } catch (error) {
        setOnboardingError(
          error instanceof Error
            ? error.message
            : 'Could not save your onboarding preferences.'
        );
      } finally {
        setSavingOnboarding(false);
      }
    };

    return (
      <div className="min-h-screen bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface flex items-center justify-center px-5 py-10">
        <form
          onSubmit={handleFinishOnboarding}
          className="max-w-2xl w-full rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-7 sm:p-9 space-y-6 shadow-sm"
        >
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center">
                <Leaf className="w-5 h-5" />
              </span>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-light-secondary dark:text-dark-secondary">
                  Welcome to NutriScan
                </p>
                <h1 className="font-headline text-2xl font-bold">
                  Set up your intelligent kitchen
                </h1>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant hover:underline cursor-pointer"
            >
              Sign out
            </button>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="onboarding-name"
              className="block text-sm font-medium"
            >
              What should we call you?
            </label>
            <input
              id="onboarding-name"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={account.displayName || 'Your first name'}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm focus:outline-none focus:ring-2 focus:ring-light-primary dark:focus:ring-dark-primary"
            />
          </div>

          {/* Core Safety Distinction */}
          <div className="rounded-2xl bg-warning/10 border border-warning/30 p-5 space-y-3">
            <div className="flex items-center gap-2 text-warning font-semibold text-sm">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>Important Food-Safety & Nutrition Boundaries</span>
            </div>
            <ul className="space-y-2 text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-warning shrink-0 mt-0.5" />
                <span>
                  <strong>Visible condition is not food safety:</strong> An
                  ordinary photo cannot detect invisible bacteria, pathogens, or
                  internal spoilage. Always rely on smell, texture, storage
                  history, and safe-handling judgment.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-warning shrink-0 mt-0.5" />
                <span>
                  <strong>Estimated windows, never guarantees:</strong> Freshness
                  ranges are food-specific estimates, not guaranteed expiry
                  dates.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-warning shrink-0 mt-0.5" />
                <span>
                  <strong>Informational nutrition support only:</strong>{' '}
                  NutriScan never diagnoses conditions, prescribes medical
                  diets, or replaces healthcare advice. Personal Nutrition is
                  100% optional.
                </span>
              </li>
            </ul>
          </div>

          <label className="flex items-start gap-3 p-4 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/50 dark:border-dark-outline-variant/50 cursor-pointer">
            <input
              type="checkbox"
              checked={acknowledgedSafety}
              onChange={(e) => {
                setAcknowledgedSafety(e.target.checked);
                setOnboardingError(null);
              }}
              className="mt-0.5 w-4 h-4 accent-light-primary dark:accent-dark-primary"
            />
            <span className="text-sm leading-relaxed">
              I understand that NutriScan separates{' '}
              <strong>visible condition</strong>,{' '}
              <strong>estimated freshness</strong>, and{' '}
              <strong>actual food safety</strong>, and that I remain responsible
              for deciding whether food is safe to eat.
            </span>
          </label>

          {onboardingError ? (
            <p className="text-sm text-light-error dark:text-dark-error">
              {onboardingError}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={savingOnboarding || !acknowledgedSafety}
            className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-95 transition disabled:opacity-50 cursor-pointer"
          >
            {savingOnboarding ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : null}
            <span>Enter NutriScan</span>
          </button>
        </form>
      </div>
    );
  }

  return <>{children}</>;
}
