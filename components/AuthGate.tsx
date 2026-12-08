'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  CheckCircle2,
  ChefHat,
  Eye,
  EyeOff,
  HeartPulse,
  Leaf,
  Loader2,
  Mail,
  Moon,
  Package,
  Phone,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Sun,
  UserRound,
} from 'lucide-react';
import { useNutriScan } from './NutriScanProvider';
import { SiteUtilities } from './SiteUtilities';
import {
  BUSINESS_DETAILS,
  SITE_CONTACT_EMAIL,
  SITE_CONTACT_PHONE_DISPLAY,
  SITE_CONTACT_PHONE_HREF,
  SITE_LAST_UPDATED,
} from '@/src/lib/utm';

const KNOWN_APP_ROUTES = new Set([
  '/',
  '/scanner',
  '/analysis',
  '/my-food',
  '/kitchen',
  '/recipe',
  '/nutrition',
  '/profile',
]);

function isPublicComplianceRoute(pathname: string): boolean {
  return (
    pathname === '/api' ||
    pathname.startsWith('/legal/') ||
    pathname === '/legal' ||
    pathname === '/unsubscribe' ||
    pathname === '/data-deletion'
  );
}

function isKnownRoute(pathname: string): boolean {
  if (KNOWN_APP_ROUTES.has(pathname)) return true;
  if (pathname.startsWith('/my-food/')) return true;
  return false;
}

export function AuthGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || '/';
  const {
    firebaseUser,
    authLoading,
    dataLoading,
    authError,
    account,
    theme,
    toggleTheme,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    signInAsGuest,
    clearAuthError,
    refreshWorkspace,
    completeOnboarding,
    signOutUser,
  } = useNutriScan();

  // Multi-method auth state
  const [authMode, setAuthMode] = useState<'signin' | 'signup' | 'reset'>(
    'signin'
  );
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authFullName, setAuthFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localAuthError, setLocalAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);
  const [submittingMethod, setSubmittingMethod] = useState<
    'email' | 'google' | 'guest' | null
  >(null);

  // Explicit Form Consent & Age / Guardian Consent for Kids' Data (unchecked by default — zero dark patterns)
  const [acceptedPolicies, setAcceptedPolicies] = useState(false);
  const [ageStatus, setAgeStatus] = useState<'unset' | '16_plus' | 'guardian'>(
    'unset'
  );
  const [guardianEmail, setGuardianEmail] = useState('');

  // Onboarding state
  const [displayName, setDisplayName] = useState('');
  const [acknowledgedSafety, setAcknowledgedSafety] = useState(false);
  const [onboardingAgeConfirmed, setOnboardingAgeConfirmed] = useState(false);
  const [savingOnboarding, setSavingOnboarding] = useState(false);
  const [onboardingError, setOnboardingError] = useState<string | null>(null);

  // Allow public legal/compliance routes and custom 404 pages to render without requiring login
  if (isPublicComplianceRoute(pathname) || !isKnownRoute(pathname)) {
    return <>{children}</>;
  }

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
    const switchMode = (next: 'signin' | 'signup' | 'reset') => {
      setAuthMode(next);
      setLocalAuthError(null);
      setAuthSuccess(null);
      clearAuthError();
    };

    const handleEmailSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setLocalAuthError(null);
      setAuthSuccess(null);
      clearAuthError();

      const email = authEmail.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setLocalAuthError('Please enter a valid email address.');
        return;
      }

      if (authMode === 'reset') {
        setSubmittingMethod('email');
        try {
          const ok = await sendPasswordReset(email);
          if (ok) {
            setAuthSuccess(
              `Password reset instructions have been sent to ${email}. Check your inbox and spam folder.`
            );
          }
        } finally {
          setSubmittingMethod(null);
        }
        return;
      }

      if (authPassword.length < 6) {
        setLocalAuthError('Password must be at least 6 characters.');
        return;
      }

      if (authMode === 'signup') {
        if (!acceptedPolicies) {
          setLocalAuthError(
            'Please review and agree to the Privacy Policy and Terms of Service before creating an account.'
          );
          return;
        }
        if (ageStatus === 'unset') {
          setLocalAuthError(
            'Please confirm your age (16+) or provide parent/guardian consent for a minor.'
          );
          return;
        }
        if (
          ageStatus === 'guardian' &&
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guardianEmail.trim())
        ) {
          setLocalAuthError(
            'Please enter a valid parent or legal guardian email address to confirm consent for a minor.'
          );
          return;
        }
      }

      setSubmittingMethod('email');
      try {
        if (authMode === 'signup') {
          const ok = await signUpWithEmail(email, authPassword, authFullName);
          if (ok && authFullName.trim()) {
            setDisplayName(authFullName.trim());
          }
        } else {
          await signInWithEmail(email, authPassword);
        }
      } finally {
        setSubmittingMethod(null);
      }
    };

    const handleGoogleSignIn = async () => {
      setLocalAuthError(null);
      setAuthSuccess(null);
      setSubmittingMethod('google');
      try {
        await signInWithGoogle();
      } finally {
        setSubmittingMethod(null);
      }
    };

    const handleGuestSignIn = async () => {
      setLocalAuthError(null);
      setAuthSuccess(null);
      setSubmittingMethod('guest');
      try {
        await signInAsGuest();
      } finally {
        setSubmittingMethod(null);
      }
    };

    const combinedError = localAuthError || authError;

    return (
      <div className="min-h-screen bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface flex flex-col overflow-x-clip">
        <a
          href="#signin-main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-xl focus:bg-light-primary focus:text-light-on-primary focus:text-sm focus:font-semibold"
        >
          Skip to main content
        </a>

        <header className="sticky top-0 z-40 h-16 bg-light-surface/92 dark:bg-dark-surface/92 backdrop-blur-md border-b border-light-outline-variant/40 dark:border-dark-outline-variant/40">
          <div className="max-w-5xl mx-auto h-full px-5 flex items-center justify-between gap-4">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 hover:opacity-85 transition-opacity"
            >
              <span className="w-8 h-8 rounded-lg bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center">
                <Leaf className="w-4 h-4" />
              </span>
              <span className="font-headline font-bold text-lg tracking-tight text-light-primary dark:text-dark-primary">
                NutriScan
              </span>
            </Link>

            <div className="flex items-center gap-2">
              <a
                href={`mailto:${SITE_CONTACT_EMAIL}`}
                className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface px-2.5 py-1.5 rounded-lg"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Support</span>
              </a>
              <button
                type="button"
                onClick={() => void toggleTheme()}
                aria-label={
                  theme === 'dark'
                    ? 'Switch to light mode'
                    : 'Switch to dark mode'
                }
                className="w-9 h-9 rounded-xl flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
              >
                {theme === 'dark' ? (
                  <Sun className="w-4 h-4" />
                ) : (
                  <Moon className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </header>

        <main
          id="signin-main"
          className="flex-1 flex items-center justify-center px-5 py-10"
        >
          <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            {/* Brand Editorial Column */}
            <div className="lg:col-span-7 space-y-6 min-w-0">
              <div className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-light-secondary dark:text-dark-secondary">
                  Food freshness, nutrients & medical suitability
                </p>
                <h1 className="font-headline text-4xl sm:text-5xl font-bold tracking-tight leading-[1.08]">
                  Know what is in your food and whether it fits your health.
                </h1>
                <p className="text-base sm:text-lg text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-xl leading-relaxed">
                  Scan a food photo in seconds to view approximate nutrients,
                  freshness estimates, medical condition suitability, and
                  recipes strictly matched to your dietary needs.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2">
                <div className="p-4 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                  <div className="flex items-center gap-2.5 mb-1.5">
                    <ScanLine className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                    <span className="font-semibold text-sm">
                      Fast Food & Nutrient Scan
                    </span>
                  </div>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                    Approximate calories, protein, carbs, fiber, key vitamins,
                    and freshness cues in a single pass.
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                  <div className="flex items-center gap-2.5 mb-1.5">
                    <HeartPulse className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                    <span className="font-semibold text-sm">
                      Medical Condition Checks
                    </span>
                  </div>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                    Clear informational guidance for diabetes, hypertension,
                    celiac, GERD, gout, PCOS, and more.
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                  <div className="flex items-center gap-2.5 mb-1.5">
                    <ChefHat className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                    <span className="font-semibold text-sm">
                      Strict Smart Kitchen
                    </span>
                  </div>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                    Recipes filtered strictly by your pantry, dietary style,
                    allergens, and medical conditions.
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                  <div className="flex items-center gap-2.5 mb-1.5">
                    <Package className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                    <span className="font-semibold text-sm">My Food Pantry</span>
                  </div>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                    Track real household ingredients, storage dates, and scan
                    history across sessions.
                  </p>
                </div>
              </div>
            </div>

            {/* Sign-In / Sign-Up Card */}
            <div className="lg:col-span-5 min-w-0">
              <div className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-6 sm:p-7 shadow-sm space-y-5">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-headline text-2xl font-bold">
                      {authMode === 'signup'
                        ? 'Create account'
                        : authMode === 'reset'
                          ? 'Reset password'
                          : 'Sign in'}
                    </h2>
                    {authMode !== 'reset' ? (
                      <div
                        role="tablist"
                        aria-label="Authentication mode"
                        className="inline-flex p-0.5 rounded-xl bg-light-surface-container dark:bg-dark-surface-container text-xs"
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={authMode === 'signin'}
                          onClick={() => switchMode('signin')}
                          className={`px-2.5 py-1 rounded-lg font-semibold transition cursor-pointer ${
                            authMode === 'signin'
                              ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-primary dark:text-dark-primary'
                              : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                          }`}
                        >
                          Sign In
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={authMode === 'signup'}
                          onClick={() => switchMode('signup')}
                          className={`px-2.5 py-1 rounded-lg font-semibold transition cursor-pointer ${
                            authMode === 'signup'
                              ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-primary dark:text-dark-primary'
                              : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                          }`}
                        >
                          Sign Up
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => switchMode('signin')}
                        className="text-xs font-semibold text-light-primary dark:text-dark-primary hover:underline cursor-pointer"
                      >
                        Back to sign in
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {authMode === 'signup'
                      ? 'Use your email to create a private NutriScan account.'
                      : authMode === 'reset'
                        ? 'Enter your account email and we will send a reset link.'
                        : 'Sign in with email, Google, or try NutriScan as a guest.'}
                  </p>
                </div>

                {combinedError ? (
                  <div
                    role="alert"
                    className="p-3 rounded-xl bg-light-error-container/70 dark:bg-dark-error-container/70 text-light-on-error-container dark:text-dark-on-error-container text-xs flex items-start gap-2"
                  >
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{combinedError}</span>
                  </div>
                ) : null}

                {authSuccess ? (
                  <div
                    role="status"
                    className="p-3 rounded-xl bg-success/12 border border-success/30 text-success text-xs flex items-start gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{authSuccess}</span>
                  </div>
                ) : null}

                {/* Email & Password Form */}
                <form
                  onSubmit={handleEmailSubmit}
                  className="space-y-3"
                  noValidate
                >
                  {authMode === 'signup' ? (
                    <div className="space-y-1">
                      <label
                        htmlFor="auth-fullname"
                        className="block text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                      >
                        Display Name{' '}
                        <span className="font-normal">(optional · data minimization)</span>
                      </label>
                      <input
                        id="auth-fullname"
                        type="text"
                        autoComplete="name"
                        value={authFullName}
                        onChange={(e) => setAuthFullName(e.target.value)}
                        className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm focus:outline-none focus:ring-2 focus:ring-light-primary dark:focus:ring-dark-primary"
                      />
                    </div>
                  ) : null}

                  <div className="space-y-1">
                    <label
                      htmlFor="auth-email"
                      className="block text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                    >
                      Email Address
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm focus:outline-none focus:ring-2 focus:ring-light-primary dark:focus:ring-dark-primary"
                    />
                  </div>

                  {authMode !== 'reset' ? (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor="auth-password"
                          className="block text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                        >
                          Password
                        </label>
                        {authMode === 'signin' ? (
                          <button
                            type="button"
                            onClick={() => switchMode('reset')}
                            className="text-[11px] font-medium text-light-primary dark:text-dark-primary hover:underline cursor-pointer"
                          >
                            Forgot password?
                          </button>
                        ) : null}
                      </div>
                      <div className="relative">
                        <input
                          id="auth-password"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete={
                            authMode === 'signup'
                              ? 'new-password'
                              : 'current-password'
                          }
                          required
                          value={authPassword}
                          onChange={(e) => setAuthPassword(e.target.value)}
                          className="w-full min-h-[42px] pl-3.5 pr-10 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm focus:outline-none focus:ring-2 focus:ring-light-primary dark:focus:ring-dark-primary"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={
                            showPassword ? 'Hide password' : 'Show password'
                          }
                          className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high cursor-pointer"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  ) : null}

                  {authMode === 'signup' ? (
                    <div className="space-y-2.5 pt-1">
                      <fieldset className="p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/50 dark:border-dark-outline-variant/50 space-y-2">
                        <legend className="text-[11px] font-semibold px-1 text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          Age &amp; Kids&apos; Data Consent (required)
                        </legend>
                        <label className="flex items-start gap-2 text-xs cursor-pointer">
                          <input
                            type="radio"
                            name="signup-age-consent"
                            checked={ageStatus === '16_plus'}
                            onChange={() => setAgeStatus('16_plus')}
                            className="mt-0.5 w-4 h-4 accent-light-primary dark:accent-dark-primary shrink-0"
                          />
                          <span>I confirm that I am 16 years of age or older.</span>
                        </label>
                        <label className="flex items-start gap-2 text-xs cursor-pointer">
                          <input
                            type="radio"
                            name="signup-age-consent"
                            checked={ageStatus === 'guardian'}
                            onChange={() => setAgeStatus('guardian')}
                            className="mt-0.5 w-4 h-4 accent-light-primary dark:accent-dark-primary shrink-0"
                          />
                          <span>
                            I am a parent or legal guardian providing consent for a minor under 16.
                          </span>
                        </label>
                        {ageStatus === 'guardian' ? (
                          <div className="pt-1">
                            <label
                              htmlFor="guardian-email"
                              className="block text-[11px] font-semibold mb-1 text-light-on-surface-variant dark:text-dark-on-surface-variant"
                            >
                              Parent / Guardian Email (for verifiable consent)
                            </label>
                            <input
                              id="guardian-email"
                              type="email"
                              value={guardianEmail}
                              onChange={(e) => setGuardianEmail(e.target.value)}
                              placeholder="parent@example.com"
                              className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs"
                            />
                          </div>
                        ) : null}
                      </fieldset>

                      <label className="flex items-start gap-2 text-xs cursor-pointer">
                        <input
                          type="checkbox"
                          checked={acceptedPolicies}
                          onChange={(e) => setAcceptedPolicies(e.target.checked)}
                          className="mt-0.5 w-4 h-4 accent-light-primary dark:accent-dark-primary shrink-0"
                        />
                        <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                          I agree to the{' '}
                          <Link href="/legal/terms" className="underline font-medium text-light-on-surface dark:text-dark-on-surface">
                            Terms of Service
                          </Link>{' '}
                          and{' '}
                          <Link href="/legal/privacy" className="underline font-medium text-light-on-surface dark:text-dark-on-surface">
                            Privacy Policy
                          </Link>
                          .
                        </span>
                      </label>
                    </div>
                  ) : null}

                  <button
                    type="submit"
                    disabled={submittingMethod !== null}
                    className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-95 active:scale-[0.99] transition disabled:opacity-60 cursor-pointer"
                  >
                    {submittingMethod === 'email' ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : null}
                    <span>
                      {authMode === 'signup'
                        ? 'Create Free Account'
                        : authMode === 'reset'
                          ? 'Send Reset Link'
                          : 'Sign In with Email'}
                    </span>
                  </button>
                </form>

                {/* Divider */}
                <div className="relative flex items-center">
                  <div className="flex-1 border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40" />
                  <span className="px-3 text-[11px] uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    or continue with
                  </span>
                  <div className="flex-1 border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40" />
                </div>

                {/* Google & Guest Sign-In Options */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    disabled={submittingMethod !== null}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl border border-light-outline-variant/70 dark:border-dark-outline-variant/70 bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high font-semibold text-xs flex items-center justify-center gap-2 transition disabled:opacity-60 cursor-pointer"
                  >
                    {submittingMethod === 'google' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <svg
                        className="w-4 h-4 shrink-0"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path
                          fill="currentColor"
                          d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.48-1.74 4.35-5.27 4.35-3.17 0-5.76-2.63-5.76-5.87s2.59-5.87 5.76-5.87c1.81 0 3.02.77 3.71 1.44l2.53-2.44C16.78 4.18 14.68 3.25 12.17 3.25c-4.96 0-8.98 4.02-8.98 8.98s4.02 8.98 8.98 8.98c5.18 0 8.62-3.64 8.62-8.77 0-.59-.06-1.04-.14-1.34z"
                        />
                      </svg>
                    )}
                    <span>Google</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleGuestSignIn}
                    disabled={submittingMethod !== null}
                    className="min-h-[44px] px-4 py-2.5 rounded-xl border border-light-outline-variant/70 dark:border-dark-outline-variant/70 bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high font-semibold text-xs flex items-center justify-center gap-2 transition disabled:opacity-60 cursor-pointer"
                  >
                    {submittingMethod === 'guest' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <UserRound className="w-4 h-4 shrink-0" />
                    )}
                    <span>Continue as Guest</span>
                  </button>
                </div>

                <div className="pt-3 border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40 space-y-2 text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <div className="flex items-start gap-2">
                    <ShieldCheck className="w-3.5 h-3.5 text-success shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      <strong>Data minimization &amp; free access:</strong> No payment card,
                      phone number, or ad tracking required. Personal nutrition preferences stay
                      private to your account.
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </main>

        <footer className="border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40 py-6 px-5">
          <div className="max-w-5xl mx-auto space-y-3 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <Link href="/legal/privacy" className="hover:underline underline-offset-4">
                Privacy Policy
              </Link>
              <Link href="/legal/terms" className="hover:underline underline-offset-4">
                Terms of Service
              </Link>
              <Link href="/legal/cookies" className="hover:underline underline-offset-4">
                Cookie Policy
              </Link>
              <Link href="/legal/refund" className="hover:underline underline-offset-4">
                Refund Policy
              </Link>
              <Link href="/legal/compliance" className="hover:underline underline-offset-4">
                Business &amp; SDK Audit
              </Link>
              <Link href="/data-deletion" className="hover:underline underline-offset-4">
                Data Deletion
              </Link>
              <Link href="/unsubscribe" className="hover:underline underline-offset-4">
                Unsubscribe
              </Link>
              <a href="/sitemap.xml" className="hover:underline underline-offset-4">
                Sitemap
              </a>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-light-outline-variant/30 dark:border-dark-outline-variant/30">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <a
                  href={`mailto:${SITE_CONTACT_EMAIL}`}
                  className="inline-flex items-center gap-1.5 hover:underline underline-offset-4"
                >
                  <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{SITE_CONTACT_EMAIL}</span>
                </a>
                <a
                  href={SITE_CONTACT_PHONE_HREF}
                  className="inline-flex items-center gap-1.5 hover:underline underline-offset-4"
                >
                  <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{SITE_CONTACT_PHONE_DISPLAY}</span>
                </a>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>Last updated: {SITE_LAST_UPDATED}</span>
                <span aria-hidden="true">·</span>
                <span>
                  © {new Date().getFullYear()} {BUSINESS_DETAILS.operatorName} · {BUSINESS_DETAILS.domain}
                </span>
              </div>
            </div>
          </div>
        </footer>

        <SiteUtilities authenticated={false} />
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
      displayName ||
      account.displayName ||
      firebaseUser.displayName ||
      (firebaseUser.isAnonymous ? 'Guest' : '');

    const handleFinishOnboarding = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!acknowledgedSafety) {
        setOnboardingError(
          'Please confirm you understand the food-safety distinction before continuing.'
        );
        return;
      }
      if (!onboardingAgeConfirmed) {
        setOnboardingError(
          'Please confirm you are 16+ (or have parent/guardian consent) and agree to the Privacy Policy and Terms.'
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
                <Leaf className="w-5 h-5" aria-hidden="true" />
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
              What should we call you?{' '}
              <span className="text-xs font-normal text-light-on-surface-variant dark:text-dark-on-surface-variant">
                (optional)
              </span>
            </label>
            <input
              id="onboarding-name"
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={defaultName || 'Your first name'}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm focus:outline-none focus:ring-2 focus:ring-light-primary dark:focus:ring-dark-primary"
            />
          </div>

          {/* Core Safety Distinction */}
          <div className="rounded-2xl bg-warning/10 border border-warning/30 p-5 space-y-3">
            <div className="flex items-center gap-2 text-warning font-semibold text-sm">
              <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Important Food-Safety &amp; Nutrition Boundaries</span>
            </div>
            <ul className="space-y-2 text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong>Visible condition is not food safety:</strong> An
                  ordinary photo cannot detect invisible bacteria, pathogens, or
                  internal spoilage. Always rely on smell, texture, storage
                  history, and safe-handling judgment.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong>Estimated windows, never guarantees:</strong> Freshness
                  ranges and nutrient figures are estimates, not lab measurements
                  or guaranteed expiry dates.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  <strong>Informational nutrition support only:</strong>{' '}
                  Medical condition checks are informational and never diagnose
                  conditions or replace healthcare advice.
                </span>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <label className="flex items-start gap-3 p-4 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/50 dark:border-dark-outline-variant/50 cursor-pointer">
              <input
                type="checkbox"
                checked={acknowledgedSafety}
                onChange={(e) => {
                  setAcknowledgedSafety(e.target.checked);
                  setOnboardingError(null);
                }}
                className="mt-0.5 w-4 h-4 accent-light-primary dark:accent-dark-primary shrink-0"
              />
              <span className="text-sm leading-relaxed">
                I understand that NutriScan separates{' '}
                <strong>visible condition</strong>,{' '}
                <strong>estimated freshness</strong>, and{' '}
                <strong>actual food safety</strong>, and that I remain responsible
                for deciding whether food is safe to eat.
              </span>
            </label>

            <label className="flex items-start gap-3 p-4 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/50 dark:border-dark-outline-variant/50 cursor-pointer">
              <input
                type="checkbox"
                checked={onboardingAgeConfirmed}
                onChange={(e) => {
                  setOnboardingAgeConfirmed(e.target.checked);
                  setOnboardingError(null);
                }}
                className="mt-0.5 w-4 h-4 accent-light-primary dark:accent-dark-primary shrink-0"
              />
              <span className="text-sm leading-relaxed">
                I confirm I am <strong>16+ years old</strong> (or have parent/legal guardian
                consent) and agree to the{' '}
                <Link href="/legal/privacy" className="underline font-medium">
                  Privacy Policy
                </Link>{' '}
                and{' '}
                <Link href="/legal/terms" className="underline font-medium">
                  Terms of Service
                </Link>
                .
              </span>
            </label>
          </div>

          {onboardingError ? (
            <p
              role="alert"
              className="text-sm text-light-error dark:text-dark-error"
            >
              {onboardingError}
            </p>
          ) : null}

          <button
            type="submit"
            disabled={
              savingOnboarding || !acknowledgedSafety || !onboardingAgeConfirmed
            }
            className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-95 transition disabled:opacity-50 cursor-pointer"
          >
            {savingOnboarding ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : null}
            <span>Enter NutriScan</span>
          </button>
        </form>
      </div>
    );
  }

  return <>{children}</>;
}
