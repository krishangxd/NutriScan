'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ChefHat,
  HeartPulse,
  Leaf,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  Moon,
  Package,
  Phone,
  ScanLine,
  Search,
  Sun,
  User,
  X,
} from 'lucide-react';
import { useNutriScan } from './NutriScanProvider';
import { SiteUtilities } from './SiteUtilities';
import {
  BUSINESS_DETAILS,
  resetCookieConsent,
  SITE_CONTACT_EMAIL,
  SITE_CONTACT_PHONE_DISPLAY,
  SITE_CONTACT_PHONE_HREF,
  SITE_LAST_UPDATED,
} from '@/src/lib/utm';

interface AppShellProps {
  children: React.ReactNode;
  hideNav?: boolean;
}

const DESKTOP_NAV_ITEMS = [
  {
    href: '/',
    label: 'Scan',
    icon: ScanLine,
    match: (path: string) =>
      path === '/' || path.startsWith('/scanner') || path.startsWith('/analysis'),
  },
  {
    href: '/my-food',
    label: 'My Food',
    icon: Package,
    match: (path: string) => path.startsWith('/my-food'),
  },
  {
    href: '/kitchen',
    label: 'Kitchen',
    icon: ChefHat,
    match: (path: string) =>
      path.startsWith('/kitchen') || path.startsWith('/recipe'),
  },
  {
    href: '/nutrition',
    label: 'Nutrition',
    icon: HeartPulse,
    match: (path: string) => path.startsWith('/nutrition'),
  },
  {
    href: '/profile',
    label: 'Profile',
    icon: User,
    match: (path: string) => path.startsWith('/profile'),
  },
];

const MOBILE_BOTTOM_ITEMS = [
  DESKTOP_NAV_ITEMS[0],
  DESKTOP_NAV_ITEMS[1],
  DESKTOP_NAV_ITEMS[2],
  DESKTOP_NAV_ITEMS[3],
];

export function AppShell({ children, hideNav = false }: AppShellProps) {
  const pathname = usePathname() || '/';
  const { theme, toggleTheme, account, privateInfo, signOutUser } = useNutriScan();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);

  // Scroll progress bar (compositor-friendly scaleX)
  useEffect(() => {
    let rafId = 0;
    const updateProgress = () => {
      rafId = 0;
      const doc = document.documentElement;
      const maxScroll = doc.scrollHeight - window.innerHeight;
      if (maxScroll <= 0) {
        setScrollProgress(0);
        return;
      }
      setScrollProgress(Math.min(1, Math.max(0, window.scrollY / maxScroll)));
    };
    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateProgress);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [pathname]);

  // Keyboard shortcuts: `/` for site search and `Escape` to close mobile drawer
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && mobileMenuOpen) {
        setMobileMenuOpen(false);
        return;
      }
      if (event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const target = event.target as HTMLElement | null;
        const tag = target?.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target?.isContentEditable
        ) {
          return;
        }
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const initials = (account?.displayName || privateInfo?.email || 'N')
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const currentYear = new Date().getFullYear();

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface overflow-x-clip">
      {/* Skip to Content Link */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:px-4 focus:py-2 focus:rounded-xl focus:bg-light-primary focus:text-light-on-primary focus:text-sm focus:font-semibold no-print"
      >
        Skip to main content
      </a>

      {/* Sticky Header */}
      {!hideNav ? (
        <header className="sticky top-0 z-40 h-16 bg-light-surface/92 dark:bg-dark-surface/92 backdrop-blur-md border-b border-light-outline-variant/40 dark:border-dark-outline-variant/40 no-print">
          {/* Scroll Progress Bar */}
          <div
            aria-hidden="true"
            className="absolute top-0 left-0 right-0 h-[2px] bg-transparent overflow-hidden pointer-events-none"
          >
            <div
              className="h-full w-full origin-left bg-light-primary dark:bg-dark-primary transition-transform duration-75"
              style={{ transform: `scaleX(${scrollProgress})` }}
            />
          </div>

          <div className="max-w-5xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
            {/* Clickable Logo */}
            <Link
              href="/"
              className="flex items-center gap-2.5 shrink-0 hover:opacity-85 transition-opacity"
            >
              <span className="w-8 h-8 rounded-lg bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center">
                <Leaf className="w-4 h-4" />
              </span>
              <span className="font-headline font-bold text-lg tracking-tight text-light-primary dark:text-dark-primary">
                NutriScan
              </span>
            </Link>

            {/* Desktop Primary Navigation */}
            <nav
              aria-label="Primary navigation"
              className="hidden md:flex items-center gap-1"
            >
              {DESKTOP_NAV_ITEMS.map((item) => {
                const active = item.match(pathname);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`px-3 py-2 rounded-xl text-sm font-medium flex items-center gap-1.5 transition ${
                      active
                        ? 'bg-light-secondary-container/75 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-semibold'
                        : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            {/* Right Utility Controls */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="Search site"
                title="Search (/)"
                className="w-9 h-9 rounded-xl flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
              >
                <Search className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => void toggleTheme()}
                aria-label={
                  theme === 'dark'
                    ? 'Switch to light mode'
                    : 'Switch to dark mode'
                }
                title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
                className="w-9 h-9 rounded-xl flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
              >
                {theme === 'dark' ? (
                  <Sun className="w-4 h-4" />
                ) : (
                  <Moon className="w-4 h-4" />
                )}
              </button>

              <Link
                href="/profile"
                aria-label="Open profile and settings"
                className="hidden sm:flex w-9 h-9 rounded-full overflow-hidden bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container items-center justify-center text-xs font-semibold border border-light-outline-variant/40 dark:border-dark-outline-variant/40 hover:opacity-90 transition"
              >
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
              </Link>

              <button
                type="button"
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
                aria-expanded={mobileMenuOpen}
                className="md:hidden w-9 h-9 rounded-xl flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
              >
                {mobileMenuOpen ? (
                  <X className="w-5 h-5" />
                ) : (
                  <Menu className="w-5 h-5" />
                )}
              </button>
            </div>
          </div>
        </header>
      ) : null}

      {/* Mobile Slide-Over Menu */}
      {!hideNav && mobileMenuOpen ? (
        <div
          className="md:hidden fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex justify-end no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile menu"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="w-72 max-w-[85vw] h-full bg-light-surface-container-lowest dark:bg-dark-surface-container-low border-l border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 flex flex-col justify-between overflow-y-auto">
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <Link
                  href="/"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-2 font-headline font-bold text-base text-light-primary dark:text-dark-primary"
                >
                  <span className="w-7 h-7 rounded-lg bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center">
                    <Leaf className="w-3.5 h-3.5" />
                  </span>
                  NutriScan
                </Link>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close mobile menu"
                  className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <nav aria-label="Mobile menu links" className="space-y-1">
                {DESKTOP_NAV_ITEMS.map((item) => {
                  const active = item.match(pathname);
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition ${
                        active
                          ? 'bg-light-secondary-container/75 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-semibold'
                          : 'hover:bg-light-surface-container dark:hover:bg-dark-surface-container'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
                <Link
                  href="/scanner"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition"
                >
                  <ScanLine className="w-4 h-4" />
                  <span>New Food Scan</span>
                </Link>
              </nav>

              <div className="pt-3 border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40 space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setSearchOpen(true);
                  }}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
                >
                  <Search className="w-4 h-4" />
                  <span>Search Site</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setContactOpen(true);
                  }}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>Contact Support</span>
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40 space-y-3">
              <div className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                {account?.displayName || privateInfo?.email}
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  void signOutUser();
                }}
                className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant text-xs font-semibold hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Main Content */}
      <main
        id="main-content"
        tabIndex={-1}
        className={`flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 min-w-0 overflow-x-clip focus:outline-none ${
          hideNav ? 'py-4' : 'pt-6 pb-10'
        }`}
      >
        {children}
      </main>

      {/* Minimal Footer */}
      {!hideNav ? (
        <footer className="border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40 bg-light-surface-container-low/50 dark:bg-dark-surface-container-low/50 pb-20 md:pb-8 pt-8 mt-6 no-print">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 space-y-6">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
              <div className="space-y-2 max-w-sm">
                <Link
                  href="/"
                  className="inline-flex items-center gap-2 font-headline font-bold text-base text-light-primary dark:text-dark-primary hover:opacity-85 transition-opacity"
                >
                  <span className="w-7 h-7 rounded-lg bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center">
                    <Leaf className="w-3.5 h-3.5" />
                  </span>
                  NutriScan
                </Link>
                <p className="text-xs leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Visual food inspection, approximate nutrients, medical condition suitability guidance, and preference-matched recipes.
                </p>
              </div>

              <div className="space-y-2.5">
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <Link href="/" className="hover:text-light-on-surface dark:hover:text-dark-on-surface transition">
                    Home
                  </Link>
                  <Link href="/scanner" className="hover:text-light-on-surface dark:hover:text-dark-on-surface transition">
                    Scanner
                  </Link>
                  <Link href="/my-food" className="hover:text-light-on-surface dark:hover:text-dark-on-surface transition">
                    My Food
                  </Link>
                  <Link href="/kitchen" className="hover:text-light-on-surface dark:hover:text-dark-on-surface transition">
                    Smart Kitchen
                  </Link>
                  <Link href="/nutrition" className="hover:text-light-on-surface dark:hover:text-dark-on-surface transition">
                    Nutrition
                  </Link>
                  <Link href="/profile" className="hover:text-light-on-surface dark:hover:text-dark-on-surface transition">
                    Profile &amp; FAQ
                  </Link>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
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
                  <button
                    type="button"
                    onClick={resetCookieConsent}
                    className="hover:underline underline-offset-4 cursor-pointer"
                  >
                    Cookie Settings
                  </button>
                  <a href="/sitemap.xml" className="hover:underline underline-offset-4">
                    Sitemap
                  </a>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-light-outline-variant/35 dark:border-dark-outline-variant/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <a
                  href={`mailto:${SITE_CONTACT_EMAIL}`}
                  className="inline-flex items-center gap-1.5 hover:text-light-on-surface dark:hover:text-dark-on-surface hover:underline underline-offset-4"
                >
                  <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{SITE_CONTACT_EMAIL}</span>
                </a>
                <a
                  href={SITE_CONTACT_PHONE_HREF}
                  className="inline-flex items-center gap-1.5 hover:text-light-on-surface dark:hover:text-dark-on-surface hover:underline underline-offset-4"
                >
                  <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{SITE_CONTACT_PHONE_DISPLAY}</span>
                </a>
                <span>{BUSINESS_DETAILS.supportHours}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>Last updated: {SITE_LAST_UPDATED}</span>
                <span aria-hidden="true">·</span>
                <span>
                  © {currentYear} {BUSINESS_DETAILS.operatorName} · {BUSINESS_DETAILS.domain}
                </span>
              </div>
            </div>
          </div>
        </footer>
      ) : null}

      {/* Mobile Bottom Navigation */}
      {!hideNav ? (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 h-16 bg-light-surface-container-lowest/95 dark:bg-dark-surface-container-low/95 backdrop-blur-md border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40 px-2 no-print"
        >
          <div className="h-full max-w-md mx-auto grid grid-cols-4 items-center">
            {MOBILE_BOTTOM_ITEMS.map((item) => {
              const active = item.match(pathname);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex flex-col items-center justify-center gap-1 min-h-[48px] rounded-xl transition ${
                    active
                      ? 'text-light-primary dark:text-dark-primary font-semibold'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                  }`}
                >
                  <Icon className="w-5 h-5" strokeWidth={active ? 2.25 : 1.75} />
                  <span className="text-[11px] leading-none">{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      ) : null}

      <SiteUtilities
        authenticated
        searchOpen={searchOpen}
        onCloseSearch={() => setSearchOpen(false)}
        contactOpen={contactOpen}
        onOpenContact={() => setContactOpen(true)}
        onCloseContact={() => setContactOpen(false)}
      />
    </div>
  );
}
