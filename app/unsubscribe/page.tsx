'use client';

import React, { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, Loader2, MailX, ShieldAlert } from 'lucide-react';
import { LegalLayout } from '@/components/LegalLayout';
import { useNutriScan } from '@/components/NutriScanProvider';
import { postAiJson } from '@/src/lib/api-client';
import { BUSINESS_DETAILS } from '@/src/lib/utm';

interface UnsubscribeReceipt {
  receiptId: string;
  status: string;
  channel: string;
  processedAt: string;
  message: string;
}

function UnsubscribeForm() {
  const searchParams = useSearchParams();
  const { firebaseUser, account, privateInfo, updateSettings } = useNutriScan();

  const initialEmail =
    searchParams.get('email') ||
    (!firebaseUser?.isAnonymous ? privateInfo?.email : '') ||
    '';

  const [email, setEmail] = useState(initialEmail);
  const [channel, setChannel] = useState<
    'all_non_essential' | 'freshness_reminders' | 'product_updates'
  >('all_non_essential');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<UnsubscribeReceipt | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setReceipt(null);

    const trimmed = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await postAiJson<{ receipt: UnsubscribeReceipt }>(
        '/api/compliance/unsubscribe',
        { email: trimmed, channel }
      );
      if (firebaseUser && account && channel !== 'product_updates') {
        await updateSettings({ freshnessReminders: false });
      }
      setReceipt(res.receipt);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not update your email preferences right now.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
        Every non-essential email sent by {BUSINESS_DETAILS.brandName} includes a direct link to
        this page. Opt out in one step — no sign-in required and no hidden retention hoops.
      </p>

      <form onSubmit={handleSubmit} className="space-y-4 max-w-lg" noValidate>
        <div className="space-y-1.5">
          <label htmlFor="unsub-email" className="block text-xs font-semibold">
            Email address
          </label>
          <input
            id="unsub-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm"
          />
        </div>

        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold mb-1">
            Which messages would you like to stop?
          </legend>
          {[
            {
              value: 'all_non_essential' as const,
              label: 'Unsubscribe from all non-essential emails & reminders',
            },
            {
              value: 'freshness_reminders' as const,
              label: 'Stop food freshness reminder nudges only',
            },
            {
              value: 'product_updates' as const,
              label: 'Stop product updates and feature notices only',
            },
          ].map((opt) => (
            <label
              key={opt.value}
              className="flex items-start gap-2.5 p-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/45 dark:border-dark-outline-variant/45 cursor-pointer text-xs"
            >
              <input
                type="radio"
                name="unsub-channel"
                value={opt.value}
                checked={channel === opt.value}
                onChange={() => setChannel(opt.value)}
                className="mt-0.5 w-4 h-4 accent-light-primary dark:accent-dark-primary"
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </fieldset>

        {error ? (
          <div
            role="alert"
            className="p-3 rounded-xl bg-light-error-container/75 dark:bg-dark-error-container/75 text-light-on-error-container dark:text-dark-on-error-container text-xs flex items-start gap-2"
          >
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        ) : null}

        {receipt ? (
          <div
            role="status"
            className="p-4 rounded-2xl bg-success/10 border border-success/35 text-xs space-y-1.5"
          >
            <div className="flex items-center gap-2 font-semibold text-success">
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Unsubscribed · Reference {receipt.receiptId}</span>
            </div>
            <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {receipt.message}
            </p>
          </div>
        ) : null}

        <button
          type="submit"
          disabled={submitting}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-95 transition disabled:opacity-50 cursor-pointer"
        >
          {submitting ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : (
            <MailX className="w-4 h-4" aria-hidden="true" />
          )}
          <span>Confirm Unsubscribe</span>
        </button>
      </form>
    </div>
  );
}

export default function UnsubscribePage() {
  return (
    <LegalLayout
      eyebrow="Email Preferences"
      title="Unsubscribe from Emails & Reminders"
      subtitle="Manage or stop non-essential NutriScan communications immediately. Essential security messages (such as password reset links you explicitly request) are unaffected."
    >
      <Suspense fallback={<div className="text-xs">Loading preferences...</div>}>
        <UnsubscribeForm />
      </Suspense>
    </LegalLayout>
  );
}
