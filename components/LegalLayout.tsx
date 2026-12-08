'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ArrowLeft,
  Leaf,
  Mail,
  Moon,
  Phone,
  Printer,
  Sun,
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

interface LegalLayoutProps {
  title: string;
  subtitle: string;
  eyebrow: string;
  children: React.ReactNode;
}

const LEGAL_NAV = [
  { href: '/legal/privacy', label: 'Privacy Policy' },
  { href: '/legal/terms', label: 'Terms of Service' },
  { href: '/legal/cookies', label: 'Cookie Policy' },
  { href: '/legal/refund', label: 'Refund Policy' },
  { href: '/legal/compliance', label: 'Business, SDKs & Licenses' },
  { href: '/data-deletion', label: 'Data Deletion' },
  { href: '/unsubscribe', label: 'Unsubscribe' },
];

export function LegalLayout({
  title,
  subtitle,
  eyebrow,
  children,
}: LegalLayoutProps) {
  const pathname = usePathname() || '/';
  const { theme, toggleTheme, firebaseUser } = useNutriScan();

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface overflow-x-clip">
      <a
        href="#legal-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-light-primary focus:text-light-on-primary focus:text-sm focus:font-semibold no-print"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-40 h-16 bg-light-surface/92 dark:bg-dark-surface/92 backdrop-blur-md border-b border-light-outline-variant/40 dark:border-dark-outline-variant/40 no-print">
        <div className="max-w-4xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-2 hover:opacity-85 transition-opacity shrink-0"
            >
              <span className="w-8 h-8 rounded-lg bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center">
                <Leaf className="w-4 h-4" aria-hidden="true" />
              </span>
              <span className="font-headline font-bold text-lg tracking-tight text-light-primary dark:text-dark-primary">
                NutriScan
              </span>
            </Link>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => window.print()}
              aria-label="Print this policy page"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs font-medium hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Print</span>
            </button>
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
                <Sun className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-xs font-semibold hover:opacity-95 transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{firebaseUser ? 'Back to App' : 'Sign In'}</span>
            </Link>
          </div>
        </div>
      </header>

      <main
        id="legal-main"
        tabIndex={-1}
        className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6 focus:outline-none"
      >
        <nav
          aria-label="Legal and compliance pages"
          className="flex flex-wrap gap-1.5 pb-4 border-b border-light-outline-variant/40 dark:border-dark-outline-variant/40 no-print"
        >
          {LEGAL_NAV.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  active
                    ? 'bg-light-secondary-container/80 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-semibold'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <header className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-light-secondary dark:text-dark-secondary">
            {eyebrow}
          </p>
          <h1 className="font-headline text-3xl sm:text-4xl font-bold tracking-tight">
            {title}
          </h1>
          <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed max-w-2xl">
            {subtitle}
          </p>
          <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant pt-1">
            Last updated: {SITE_LAST_UPDATED} · Operator: {BUSINESS_DETAILS.operatorName} ({BUSINESS_DETAILS.domain})
          </p>
        </header>

        <article className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-6 sm:p-8 space-y-6 text-sm leading-relaxed">
          {children}
        </article>
      </main>

      <footer className="border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40 py-6 px-4 sm:px-6 mt-8 no-print">
        <div className="max-w-4xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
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
            <Link
              href="/unsubscribe"
              className="hover:underline underline-offset-4"
            >
              Unsubscribe
            </Link>
          </div>
          <span>
            © {new Date().getFullYear()} {BUSINESS_DETAILS.operatorName} · {BUSINESS_DETAILS.domain}
          </span>
        </div>
      </footer>

      <SiteUtilities authenticated={Boolean(firebaseUser)} />
    </div>
  );
}
