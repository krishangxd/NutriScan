'use client';

import React, { useState, useSyncExternalStore } from 'react';
import { CheckCircle2, Cookie } from 'lucide-react';
import { LegalLayout } from '@/components/LegalLayout';
import {
  getCookieConsent,
  setCookieConsent,
} from '@/src/lib/utm';

function subscribeConsent(callback: () => void) {
  window.addEventListener('storage', callback);
  window.addEventListener('nutriscan-consent-change', callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener('nutriscan-consent-change', callback);
  };
}

function getClientConsent(): 'all' | 'essential' | 'unset' {
  return getCookieConsent() ?? 'unset';
}

function getServerConsent(): 'all' | 'essential' | 'unset' {
  return 'unset';
}

export default function CookiePolicyPage() {
  const consent = useSyncExternalStore(
    subscribeConsent,
    getClientConsent,
    getServerConsent
  );
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const choose = (next: 'all' | 'essential') => {
    setCookieConsent(next);
    setSavedNotice(
      next === 'all'
        ? 'Saved: Essential storage + optional referral (UTM) tracking enabled.'
        : 'Saved: Essential storage only. Optional referral (UTM) data cleared.'
    );
  };

  return (
    <LegalLayout
      eyebrow="Browser Storage & Cookies"
      title="Cookie & Storage Policy"
      subtitle="Full transparency on every cookie and browser storage key NutriScan uses — with zero advertising trackers and instant preference control."
    >
      <section className="rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Cookie className="w-4 h-4 text-light-primary dark:text-dark-primary" aria-hidden="true" />
          <h2 className="font-headline text-base font-bold">Manage Your Preference</h2>
        </div>
        <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
          Current setting:{' '}
          <strong className="text-light-on-surface dark:text-dark-on-surface">
            {consent === 'all'
              ? 'Essential + Optional Referral (UTM)'
              : consent === 'essential'
                ? 'Essential Storage Only'
                : 'Not yet selected'}
          </strong>
        </p>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => choose('essential')}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-xs font-semibold hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high transition cursor-pointer"
          >
            Use Essential Only
          </button>
          <button
            type="button"
            onClick={() => choose('all')}
            className="min-h-[40px] px-4 py-2 rounded-xl border border-light-primary dark:border-dark-primary bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-xs font-semibold hover:opacity-95 transition cursor-pointer"
          >
            Accept Essential + Optional UTM
          </button>
        </div>
        {savedNotice ? (
          <p role="status" className="text-xs text-success flex items-center gap-1.5 pt-1">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{savedNotice}</span>
          </p>
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className="font-headline text-lg font-bold">Exact Storage Inventory</h2>
        <div className="overflow-x-auto rounded-2xl border border-light-outline-variant/50 dark:border-dark-outline-variant/50">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-light-surface-container-low dark:bg-dark-surface-container border-b border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                <th className="p-3 font-semibold">Key / Mechanism</th>
                <th className="p-3 font-semibold">Category</th>
                <th className="p-3 font-semibold">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant/30 dark:divide-dark-outline-variant/30 text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <tr>
                <td className="p-3 font-mono text-light-on-surface dark:text-dark-on-surface">
                  Firebase Auth Session
                </td>
                <td className="p-3">Strictly Essential</td>
                <td className="p-3">Keeps you securely signed in across page reloads.</td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-light-on-surface dark:text-dark-on-surface">
                  nutriscan_theme
                </td>
                <td className="p-3">Strictly Essential</td>
                <td className="p-3">Remembers your Light or Dark appearance preference.</td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-light-on-surface dark:text-dark-on-surface">
                  nutriscan_cookie_consent
                </td>
                <td className="p-3">Strictly Essential</td>
                <td className="p-3">Stores your cookie consent decision so the banner does not repeat.</td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-light-on-surface dark:text-dark-on-surface">
                  IndexedDB (nutriscan_photos)
                </td>
                <td className="p-3">Strictly Essential (Local)</td>
                <td className="p-3">Stores your compressed food photos on your own device only.</td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-light-on-surface dark:text-dark-on-surface">
                  nutriscan_privacy_passcode
                </td>
                <td className="p-3">Optional Feature</td>
                <td className="p-3">Stores a salted SHA-256 hash only if you enable the local privacy lock.</td>
              </tr>
              <tr>
                <td className="p-3 font-mono text-light-on-surface dark:text-dark-on-surface">
                  nutriscan_utm_attribution
                </td>
                <td className="p-3">Optional Analytics</td>
                <td className="p-3">
                  Stores first-party campaign referral tags (UTM) only if you accept optional storage.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-headline text-lg font-bold">No Third-Party Ad Trackers</h2>
        <p className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
          NutriScan does not load third-party advertising pixels, cross-site retargeting cookies,
          session-replay scripts, or data-broker SDKs.
        </p>
      </section>
    </LegalLayout>
  );
}
