'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ChefHat,
  Leaf,
  Moon,
  Package,
  ScanLine,
  Sun,
  User,
} from 'lucide-react';
import { useNutriScan } from './NutriScanProvider';

interface AppShellProps {
  children: React.ReactNode;
  hideNav?: boolean;
}

const NAV_ITEMS = [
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
    href: '/profile',
    label: 'Profile',
    icon: User,
    match: (path: string) =>
      path.startsWith('/profile') || path.startsWith('/nutrition'),
  },
];

export function AppShell({ children, hideNav = false }: AppShellProps) {
  const pathname = usePathname() || '/';
  const { theme, toggleTheme, account, privateInfo } = useNutriScan();

  const initials = (account?.displayName || privateInfo?.email || 'N')
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface">
      {/* Desktop / Mobile Top Bar */}
      {!hideNav ? (
        <header className="sticky top-0 z-40 h-16 bg-light-surface/90 dark:bg-dark-surface/90 backdrop-blur-md border-b border-light-outline-variant/40 dark:border-dark-outline-variant/40 no-print">
          <div className="max-w-5xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
            {/* Left: Brand Wordmark */}
            <Link href="/" className="flex items-center gap-2.5 shrink-0">
              <span className="w-8 h-8 rounded-lg bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center">
                <Leaf className="w-4 h-4" />
              </span>
              <span className="font-headline font-bold text-lg tracking-tight text-light-primary dark:text-dark-primary">
                NutriScan
              </span>
            </Link>

            {/* Center: Desktop Navigation */}
            <nav
              aria-label="Primary navigation"
              className="hidden md:flex items-center gap-1"
            >
              {NAV_ITEMS.map((item) => {
                const active = item.match(pathname);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`px-3.5 py-2 rounded-xl text-sm font-medium flex items-center gap-2 transition ${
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

            {/* Right: Theme Toggle & Profile Avatar */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void toggleTheme()}
                aria-label={
                  theme === 'dark'
                    ? 'Switch to light theme'
                    : 'Switch to dark theme'
                }
                className="w-10 h-10 rounded-xl flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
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
                className="w-9 h-9 rounded-full overflow-hidden bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary-container dark:text-dark-on-primary-container flex items-center justify-center text-xs font-semibold border border-light-outline-variant/40 dark:border-dark-outline-variant/40"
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
            </div>
          </div>
        </header>
      ) : null}

      {/* Main Content */}
      <main
        className={`flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 ${
          hideNav ? 'py-4' : 'pt-6 pb-24 md:pb-12'
        }`}
      >
        {children}
      </main>

      {/* Mobile Bottom Navigation */}
      {!hideNav ? (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 h-16 bg-light-surface-container-lowest/95 dark:bg-dark-surface-container-low/95 backdrop-blur-md border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40 px-2 no-print"
        >
          <div className="h-full max-w-md mx-auto grid grid-cols-4 items-center">
            {NAV_ITEMS.map((item) => {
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
    </div>
  );
}
