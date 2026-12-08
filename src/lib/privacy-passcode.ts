'use client';

const HASH_STORAGE_KEY = 'nutriscan_nutrition_passcode_hash';
const UNLOCK_SESSION_KEY = 'nutriscan_nutrition_unlocked';

async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(`nutriscan-v1:${value}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function hasPrivacyPasscode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.localStorage.getItem(HASH_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function isNutritionUnlocked(): boolean {
  if (typeof window === 'undefined') return true;
  if (!hasPrivacyPasscode()) return true;
  try {
    return window.sessionStorage.getItem(UNLOCK_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export async function setPrivacyPasscode(passcode: string): Promise<void> {
  const hash = await sha256Hex(passcode);
  window.localStorage.setItem(HASH_STORAGE_KEY, hash);
  window.sessionStorage.setItem(UNLOCK_SESSION_KEY, '1');
}

export async function verifyPrivacyPasscode(passcode: string): Promise<boolean> {
  const stored = window.localStorage.getItem(HASH_STORAGE_KEY);
  if (!stored) return true;
  const candidate = await sha256Hex(passcode);
  const matched = candidate === stored;
  if (matched) {
    window.sessionStorage.setItem(UNLOCK_SESSION_KEY, '1');
  }
  return matched;
}

export function lockNutritionSession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(UNLOCK_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function clearPrivacyPasscode(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(HASH_STORAGE_KEY);
    window.sessionStorage.removeItem(UNLOCK_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}
