'use client';

export const SITE_URL = 'https://nutriscan.brainsmiths.in';
export const SITE_LAST_UPDATED = 'December 14, 2026';
export const SITE_CONTACT_EMAIL = 'krishangxd@gmail.com';
export const SITE_PRIVACY_EMAIL = 'krishangxd@gmail.com';

export const BUSINESS_DETAILS = {
  brandName: 'NutriScan',
  operatorName: 'Brainsmiths Digital',
  domain: 'nutriscan.brainsmiths.in',
  websiteUrl: SITE_URL,
  supportEmail: SITE_CONTACT_EMAIL,
  privacyEmail: SITE_PRIVACY_EMAIL,
  jurisdiction: 'India',
  pricingSummary: 'Free to use · Zero hidden fees · No automatic billing',
  dataDeletionUrl: `${SITE_URL}/data-deletion`,
} as const;

export interface UtmAttribution {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
  landingPath: string;
  capturedAt: string;
}

const SESSION_KEY = 'nutriscan_utm_session';
const STORAGE_KEY = 'nutriscan_utm_attribution';
const CONSENT_KEY = 'nutriscan_cookie_consent';

const UTM_KEYS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
] as const;

export function getCookieConsent(): 'all' | 'essential' | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(CONSENT_KEY);
    if (val === 'all' || val === 'essential') return val;
    return null;
  } catch {
    return null;
  }
}

export function setCookieConsent(choice: 'all' | 'essential'): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CONSENT_KEY, choice);
    if (choice === 'all') {
      const sessionRaw = window.sessionStorage.getItem(SESSION_KEY);
      if (sessionRaw) {
        window.localStorage.setItem(STORAGE_KEY, sessionRaw);
      }
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
      window.sessionStorage.removeItem(SESSION_KEY);
    }
    window.dispatchEvent(new Event('nutriscan-consent-change'));
  } catch {
    // Ignore storage errors in restricted browsing modes
  }
}

export function resetCookieConsent(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(CONSENT_KEY);
    window.localStorage.removeItem(STORAGE_KEY);
    window.sessionStorage.removeItem(SESSION_KEY);
    window.dispatchEvent(new Event('nutriscan-consent-change'));
  } catch {
    // Ignore storage errors
  }
}

export function captureUtmParams(): UtmAttribution | null {
  if (typeof window === 'undefined') return null;
  try {
    // Data minimization: only persist referral parameters when consent allows it
    const consent = getCookieConsent();
    if (consent === 'essential') {
      return null;
    }

    const params = new URLSearchParams(window.location.search);
    const found: Partial<Record<(typeof UTM_KEYS)[number], string>> = {};
    let hasAny = false;

    for (const key of UTM_KEYS) {
      const val = params.get(key)?.trim();
      if (val) {
        found[key] = val.slice(0, 120);
        hasAny = true;
      }
    }

    if (!hasAny) {
      return getStoredUtm();
    }

    const payload: UtmAttribution = {
      ...found,
      landingPath: window.location.pathname || '/',
      capturedAt: new Date().toISOString(),
    };

    const serialized = JSON.stringify(payload);
    window.sessionStorage.setItem(SESSION_KEY, serialized);

    if (consent === 'all') {
      window.localStorage.setItem(STORAGE_KEY, serialized);
    }

    return payload;
  } catch {
    return null;
  }
}

export function getStoredUtm(): UtmAttribution | null {
  if (typeof window === 'undefined') return null;
  try {
    if (getCookieConsent() === 'essential') return null;
    const raw =
      window.sessionStorage.getItem(SESSION_KEY) ||
      window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UtmAttribution;
    return parsed && typeof parsed.landingPath === 'string' ? parsed : null;
  } catch {
    return null;
  }
}
