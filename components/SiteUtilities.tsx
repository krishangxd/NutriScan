'use client';

import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowUp,
  Check,
  ChefHat,
  Cookie,
  Copy,
  HeartPulse,
  Home,
  Mail,
  MessageSquare,
  Package,
  Phone,
  ScanLine,
  Search,
  Send,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { useNutriScan } from './NutriScanProvider';
import {
  BUSINESS_DETAILS,
  captureUtmParams,
  getCookieConsent,
  getStoredUtm,
  setCookieConsent,
  SITE_CONTACT_EMAIL,
  SITE_CONTACT_PHONE_DISPLAY,
  SITE_CONTACT_PHONE_HREF,
  type UtmAttribution,
} from '@/src/lib/utm';

interface SiteUtilitiesProps {
  authenticated: boolean;
  searchOpen?: boolean;
  onCloseSearch?: () => void;
  contactOpen?: boolean;
  onOpenContact?: () => void;
  onCloseContact?: () => void;
}

const SITE_PAGES = [
  {
    href: '/',
    title: 'Home Dashboard',
    subtitle: 'Overview, recent food scans, and quick actions',
    keywords: 'home dashboard overview scan summary',
    icon: Home,
  },
  {
    href: '/scanner',
    title: 'Food Scanner',
    subtitle: 'Scan a food photo for freshness, nutrients, and medical checks',
    keywords: 'scan photo camera freshness nutrients diabetes medical condition',
    icon: ScanLine,
  },
  {
    href: '/my-food',
    title: 'My Food Pantry',
    subtitle: 'Track pantry items, freshness status, and storage notes',
    keywords: 'pantry fridge freezer food inventory items',
    icon: Package,
  },
  {
    href: '/kitchen',
    title: 'Smart Kitchen',
    subtitle: 'Recipes matched to your ingredients, preferences, and medical profile',
    keywords: 'recipes cook meal planner health taste diet medical',
    icon: ChefHat,
  },
  {
    href: '/nutrition',
    title: 'Personal Nutrition & Medical Conditions',
    subtitle: 'Dietary styles, allergens, intolerances, and medical conditions',
    keywords: 'allergies intolerances vegan gluten diabetes hypertension pcos',
    icon: HeartPulse,
  },
  {
    href: '/profile',
    title: 'Profile, Privacy & FAQ',
    subtitle: 'Account settings, dark mode, privacy passcode, and FAQ',
    keywords: 'settings account theme dark mode passcode faq help',
    icon: User,
  },
  {
    href: '/legal/privacy',
    title: 'Privacy Policy',
    subtitle: 'Data minimization, age consent, and privacy rights',
    keywords: 'privacy policy gdpr coppa kids consent data minimization',
    icon: ShieldCheck,
  },
  {
    href: '/legal/terms',
    title: 'Terms of Service',
    subtitle: 'Informational boundaries, acceptable use, and transparent pricing',
    keywords: 'terms of service legal agreement pricing no hidden fees',
    icon: ShieldCheck,
  },
  {
    href: '/legal/cookies',
    title: 'Cookie & Storage Policy',
    subtitle: 'Manage browser storage preferences and inspect keys',
    keywords: 'cookies storage banner preferences utm',
    icon: Cookie,
  },
  {
    href: '/legal/refund',
    title: 'Refund & Pricing Policy',
    subtitle: 'Free access, zero hidden fees, and 14-day refund commitment',
    keywords: 'refund billing pricing policy free',
    icon: ShieldCheck,
  },
  {
    href: '/legal/compliance',
    title: 'Business Details, SDK Audit & Licenses',
    subtitle: 'Brainsmiths Digital details, SDK audit, and font/image licenses',
    keywords: 'business details sdk audit licenses fonts images accessibility',
    icon: ShieldCheck,
  },
  {
    href: '/data-deletion',
    title: 'Data Deletion Requests',
    subtitle: 'Permanently delete your account and all stored NutriScan data',
    keywords: 'delete data erase account gdpr right to erasure',
    icon: ShieldCheck,
  },
  {
    href: '/unsubscribe',
    title: 'Email & Reminder Unsubscribe',
    subtitle: 'One-step opt out from non-essential emails and nudges',
    keywords: 'unsubscribe email preferences opt out reminders',
    icon: Mail,
  },
];

function subscribeConsent(callback: () => void) {
  window.addEventListener('storage', callback);
  window.addEventListener('nutriscan-consent-change', callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener('nutriscan-consent-change', callback);
  };
}

function getClientConsentSnapshot(): 'all' | 'essential' | 'unset' {
  return getCookieConsent() ?? 'unset';
}

function getServerConsentSnapshot(): 'all' | 'essential' | 'unset' {
  return 'all';
}

export function SiteUtilities({
  authenticated,
  searchOpen = false,
  onCloseSearch,
  contactOpen: externalContactOpen,
  onOpenContact,
  onCloseContact,
}: SiteUtilitiesProps) {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const { foodItems, recipes, account, privateInfo } = useNutriScan();

  const consent = useSyncExternalStore(
    subscribeConsent,
    getClientConsentSnapshot,
    getServerConsentSnapshot
  );

  const [showBackToTop, setShowBackToTop] = useState(false);
  const [internalContactOpen, setInternalContactOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Contact form state
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactConsent, setContactConsent] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);
  const [contactSuccess, setContactSuccess] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [utmInfo, setUtmInfo] = useState<UtmAttribution | null>(null);

  const isContactOpen = externalContactOpen ?? internalContactOpen;

  const openContactModal = () => {
    setUtmInfo(getStoredUtm());
    setContactError(null);
    setContactSuccess(null);
    if (!contactName && account?.displayName) {
      setContactName(account.displayName);
    }
    if (!contactEmail && privateInfo?.email) {
      setContactEmail(privateInfo.email);
    }
    if (onOpenContact) {
      onOpenContact();
    } else {
      setInternalContactOpen(true);
    }
  };

  const closeContactModal = () => {
    if (onCloseContact) {
      onCloseContact();
    } else {
      setInternalContactOpen(false);
    }
  };

  // Capture UTM parameters on navigation
  useEffect(() => {
    captureUtmParams();
  }, [pathname]);

  // Show back-to-top button on scroll
  useEffect(() => {
    const onScroll = () => {
      setShowBackToTop(window.scrollY > 320);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Close search or contact modals on Escape
  useEffect(() => {
    if (!searchOpen && !isContactOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (searchOpen && onCloseSearch) onCloseSearch();
        if (isContactOpen) {
          if (onCloseContact) onCloseContact();
          else setInternalContactOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchOpen, isContactOpen, onCloseSearch, onCloseContact]);

  const handleConsent = (choice: 'all' | 'essential') => {
    setCookieConsent(choice);
    window.dispatchEvent(new Event('nutriscan-consent-change'));
  };

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(SITE_CONTACT_EMAIL);
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 1800);
    } catch {
      // Clipboard may be unavailable
    }
  };

  const handleContactSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setContactError(null);
    setContactSuccess(null);

    const trimmedName = contactName.trim();
    const trimmedEmail = contactEmail.trim();
    const trimmedMsg = contactMessage.trim();

    if (trimmedName.length < 2) {
      setContactError('Please enter your name (at least 2 characters).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setContactError('Please enter a valid email address so we can reply.');
      return;
    }
    if (trimmedMsg.length < 10) {
      setContactError('Please write at least 10 characters describing your question or feedback.');
      return;
    }
    if (!contactConsent) {
      setContactError('Please check the consent box so we may reply to your message.');
      return;
    }

    const utmLine = utmInfo
      ? `Source: ${utmInfo.utm_source || 'direct'} / ${utmInfo.utm_campaign || 'general'}`
      : '';
    const subject = encodeURIComponent(`NutriScan Support from ${trimmedName}`);
    const body = encodeURIComponent(
      `${trimmedMsg}\n\nFrom: ${trimmedName} (${trimmedEmail})\nPage: ${pathname}${utmLine ? `\n${utmLine}` : ''}\n\n---\nManage email preferences or unsubscribe: ${BUSINESS_DETAILS.unsubscribeUrl}?email=${encodeURIComponent(trimmedEmail)}`
    );

    setContactSuccess(
      `Message validated and ready. You can also send it directly via email to ${SITE_CONTACT_EMAIL}.`
    );
    setContactMessage('');
    setContactConsent(false);

    // Open mail client without using window.open (iframe-safe anchor navigation)
    const link = document.createElement('a');
    link.href = `mailto:${SITE_CONTACT_EMAIL}?subject=${subject}&body=${body}`;
    link.click();
  };

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matchingPages = SITE_PAGES.filter((p) =>
      !q
        ? true
        : p.title.toLowerCase().includes(q) ||
          p.subtitle.toLowerCase().includes(q) ||
          p.keywords.toLowerCase().includes(q)
    );

    const matchingFoods = authenticated
      ? foodItems
          .filter((item) =>
            !q
              ? false
              : item.name.toLowerCase().includes(q) ||
                item.category.toLowerCase().includes(q) ||
                item.storageLocation.toLowerCase().includes(q)
          )
          .slice(0, 6)
      : [];

    const matchingRecipes = authenticated
      ? recipes
          .filter((r) =>
            !q
              ? false
              : r.title.toLowerCase().includes(q) ||
                r.nutritionExplanation.toLowerCase().includes(q) ||
                r.availableIngredients.some((i) =>
                  i.toLowerCase().includes(q)
                ) ||
                r.missingIngredients.some((i) => i.toLowerCase().includes(q))
          )
          .slice(0, 5)
      : [];

    return { matchingPages, matchingFoods, matchingRecipes };
  }, [searchQuery, authenticated, foodItems, recipes]);

  return (
    <>
      {/* Site Search Modal */}
      {searchOpen && onCloseSearch ? (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-start justify-center p-4 pt-16 sm:pt-24 no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Search NutriScan"
          onClick={(e) => {
            if (e.target === e.currentTarget) onCloseSearch();
          }}
        >
          <div className="w-full max-w-lg rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/60 dark:border-dark-outline-variant/60 shadow-xl overflow-hidden">
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-light-outline-variant/40 dark:border-dark-outline-variant/40">
              <Search className="w-4 h-4 text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0" />
              <input
                type="search"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search pages, saved foods, or recipes..."
                aria-label="Search NutriScan pages, foods, and recipes"
                className="w-full bg-transparent text-sm focus:outline-none"
              />
              <button
                type="button"
                onClick={onCloseSearch}
                aria-label="Close search"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-[60vh] overflow-y-auto p-3 space-y-4">
              {searchResults.matchingFoods.length > 0 ? (
                <div className="space-y-1">
                  <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    My Food
                  </p>
                  {searchResults.matchingFoods.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onCloseSearch();
                        router.push(`/my-food/${item.id}`);
                      }}
                      className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="text-sm font-medium truncate">{item.name}</span>
                      <span className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant capitalize shrink-0">
                        {item.category}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}

              {searchResults.matchingRecipes.length > 0 ? (
                <div className="space-y-1">
                  <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Saved Recipes
                  </p>
                  {searchResults.matchingRecipes.map((recipe) => (
                    <button
                      key={recipe.id}
                      type="button"
                      onClick={() => {
                        onCloseSearch();
                        router.push(`/recipe?id=${recipe.id}`);
                      }}
                      className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="text-sm font-medium truncate">{recipe.title}</span>
                      <span className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
                        {recipe.prepMinutes}m
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}

              <div className="space-y-1">
                <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Pages & Tools
                </p>
                {searchResults.matchingPages.length === 0 ? (
                  <p className="px-3 py-4 text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    No matching results for &ldquo;{searchQuery}&rdquo;.
                  </p>
                ) : (
                  searchResults.matchingPages.map((page) => {
                    const Icon = page.icon;
                    return (
                      <Link
                        key={page.href}
                        href={page.href}
                        onClick={onCloseSearch}
                        className="flex items-start gap-3 px-3 py-2.5 rounded-xl hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition"
                      >
                        <Icon className="w-4 h-4 mt-0.5 text-light-primary dark:text-dark-primary shrink-0" />
                        <div className="min-w-0">
                          <p className="text-sm font-medium">{page.title}</p>
                          <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                            {page.subtitle}
                          </p>
                        </div>
                      </Link>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Contact / Support Modal */}
      {isContactOpen ? (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="contact-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeContactModal();
          }}
        >
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/60 dark:border-dark-outline-variant/60 p-6 shadow-xl space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="contact-modal-title" className="font-headline font-bold text-lg">
                  Contact NutriScan Support
                </h2>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                  Questions, feedback, or bug reports — reach us directly.
                </p>
              </div>
              <button
                type="button"
                onClick={closeContactModal}
                aria-label="Close contact dialog"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/40 dark:border-dark-outline-variant/40 min-w-0">
                <a
                  href={`mailto:${SITE_CONTACT_EMAIL}`}
                  className="inline-flex items-center gap-1.5 font-medium hover:underline truncate min-w-0"
                >
                  <Mail className="w-3.5 h-3.5 shrink-0 text-light-primary dark:text-dark-primary" />
                  <span className="truncate">{SITE_CONTACT_EMAIL}</span>
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopyEmail()}
                  aria-label="Copy support email"
                  className="p-1 rounded hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high cursor-pointer shrink-0"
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
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/40 dark:border-dark-outline-variant/40 font-medium hover:underline"
              >
                <Phone className="w-3.5 h-3.5 shrink-0 text-light-primary dark:text-dark-primary" />
                <span>{SITE_CONTACT_PHONE_DISPLAY}</span>
              </a>
            </div>

            <form onSubmit={handleContactSubmit} className="space-y-3" noValidate>
              <div>
                <label htmlFor="contact-name" className="block text-xs font-medium mb-1">
                  Your name
                </label>
                <input
                  id="contact-name"
                  type="text"
                  required
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm focus:outline-none focus:ring-2 focus:ring-light-primary dark:focus:ring-dark-primary"
                />
              </div>
              <div>
                <label htmlFor="contact-email" className="block text-xs font-medium mb-1">
                  Email address
                </label>
                <input
                  id="contact-email"
                  type="email"
                  required
                  value={contactEmail}
                  onChange={(e) => setContactEmail(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm focus:outline-none focus:ring-2 focus:ring-light-primary dark:focus:ring-dark-primary"
                />
              </div>
              <div>
                <label htmlFor="contact-message" className="block text-xs font-medium mb-1">
                  How can we help?
                </label>
                <textarea
                  id="contact-message"
                  rows={3}
                  required
                  value={contactMessage}
                  onChange={(e) => setContactMessage(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-sm focus:outline-none focus:ring-2 focus:ring-light-primary dark:focus:ring-dark-primary"
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant cursor-pointer">
                <input
                  type="checkbox"
                  checked={contactConsent}
                  onChange={(e) => setContactConsent(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-light-primary dark:accent-dark-primary shrink-0"
                />
                <span>
                  I consent to {BUSINESS_DETAILS.operatorName} using my name and email solely to
                  reply to this support message per the{' '}
                  <Link
                    href="/legal/privacy"
                    onClick={closeContactModal}
                    className="underline font-medium text-light-on-surface dark:text-dark-on-surface"
                  >
                    Privacy Policy
                  </Link>
                  .
                </span>
              </label>

              {contactError ? (
                <p
                  role="alert"
                  className="p-3 rounded-xl bg-light-error-container/80 dark:bg-dark-error-container/80 text-light-on-error-container dark:text-dark-on-error-container text-xs"
                >
                  {contactError}
                </p>
              ) : null}

              {contactSuccess ? (
                <p
                  role="status"
                  className="p-3 rounded-xl bg-success/10 border border-success/30 text-success text-xs"
                >
                  {contactSuccess}
                </p>
              ) : null}

              <button
                type="submit"
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-95 transition cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>Send Message</span>
              </button>
            </form>
          </div>
        </div>
      ) : null}

      {/* Floating Back-to-Top & Contact Controls */}
      <div
        className={`fixed right-4 z-30 flex flex-col items-end gap-2 no-print ${
          authenticated ? 'bottom-20 md:bottom-6' : 'bottom-5'
        }`}
      >
        {showBackToTop ? (
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            aria-label="Back to top"
            title="Back to top"
            className="w-10 h-10 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-light-on-surface dark:text-dark-on-surface shadow-sm hover:bg-light-surface-container dark:hover:bg-dark-surface-container-highest transition flex items-center justify-center cursor-pointer"
          >
            <ArrowUp className="w-4 h-4" />
          </button>
        ) : null}

        <button
          type="button"
          onClick={openContactModal}
          aria-label="Open support and contact form"
          className="h-10 px-3.5 rounded-full bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary shadow-sm hover:opacity-95 transition inline-flex items-center gap-2 text-xs font-semibold cursor-pointer"
        >
          <MessageSquare className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Contact</span>
        </button>
      </div>

      {/* Transparent, Equal-Weight Cookie Consent Banner (Zero Dark Patterns) */}
      {consent === 'unset' ? (
        <aside
          aria-label="Cookie preferences"
          className={`fixed left-4 right-4 sm:right-auto sm:max-w-md z-40 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/60 dark:border-dark-outline-variant/60 p-4 shadow-lg no-print ${
            authenticated ? 'bottom-20 md:bottom-5' : 'bottom-5'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <Cookie className="w-4 h-4 mt-0.5 text-light-primary dark:text-dark-primary shrink-0" aria-hidden="true" />
            <div className="space-y-3 min-w-0">
              <p className="text-xs leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant">
                NutriScan uses strictly essential storage for sign-in and theme settings, plus
                optional first-party referral (UTM) storage. Zero ad trackers.{' '}
                <Link
                  href="/legal/cookies"
                  className="underline font-medium text-light-on-surface dark:text-dark-on-surface"
                >
                  Cookie Policy
                </Link>
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleConsent('essential')}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container text-xs font-semibold hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high transition cursor-pointer"
                >
                  Essential only
                </button>
                <button
                  type="button"
                  onClick={() => handleConsent('all')}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container text-xs font-semibold hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high transition cursor-pointer"
                >
                  Accept all
                </button>
              </div>
            </div>
          </div>
        </aside>
      ) : null}
    </>
  );
}
