'use client';

export const SITE_LAST_UPDATED = 'December 8, 2026';
export const SITE_CONTACT_EMAIL = 'support@brainsmiths.in';
export const SITE_CONTACT_PHONE_DISPLAY = '+91 98765 43210';
export const SITE_CONTACT_PHONE_HREF = 'tel:+919876543210';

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
    }
  } catch {
    // Ignore storage errors in restricted browsing modes
  }
}

export function captureUtmParams(): UtmAttribution | null {
  if (typeof window === 'undefined') return null;
  try {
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

    if (getCookieConsent() === 'all') {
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
