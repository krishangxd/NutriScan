'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Database,
  Eye,
  EyeOff,
  Gauge,
  KeyRound,
  Leaf,
  Loader2,
  Lock,
  Moon,
  RefreshCw,
  Server,
  ShieldCheck,
  Sun,
  Terminal,
  Trash2,
  Zap,
} from 'lucide-react';
import { useNutriScan } from './NutriScanProvider';

interface AdminStatusResponse {
  configured: boolean;
  mode: 'env' | 'claimed' | 'unclaimed';
  claimedAt: string | null;
  runtime: string;
  port: number;
  maxConcurrency: number;
}

interface EndpointStat {
  path: string;
  hits: number;
  errors: number;
  avgLatencyMs: number;
}

interface RecentActivityRow {
  timestamp: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
}

interface CatalogRow {
  method: string;
  path: string;
  auth: string;
  purpose: string;
}

interface AdminOverviewResponse {
  service: string;
  runtime: string;
  host: string;
  port: number;
  dashboardPath: string;
  authMode: 'env' | 'claimed' | 'unclaimed';
  claimedAt: string | null;
  aiBaseUrl?: string;
  geminiConfigured: boolean;
  visionModel?: string;
  primaryModel: string;
  fallbackModel: string;
  concurrency: {
    activeRequests: number;
    maxConcurrency: number;
  };
  cache: {
    entries: number;
    maxEntries: number;
    hits: number;
    misses: number;
    hitRatePct: number;
  };
  rateLimiter: {
    activeClients: number;
    maxRequestsPerWindow: number;
    windowSeconds: number;
  };
  metrics: {
    startedAt: string;
    uptimeSeconds: number;
    totalRequests: number;
    totalErrors: number;
    peakConcurrency: number;
    endpoints: EndpointStat[];
    recentActivity: RecentActivityRow[];
  };
  catalog: CatalogRow[];
}

function formatUptime(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function generateStrongAdminKey(): string {
  const alphabet =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let out = 'nsk_';
  for (let i = 0; i < bytes.length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function ApiAdminDashboard() {
  const { toggleTheme } = useNutriScan();

  // Strictly in-memory admin key (never persisted to localStorage/sessionStorage)
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [confirmKeyInput, setConfirmKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);

  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [serverStatus, setServerStatus] = useState<AdminStatusResponse | null>(
    null
  );

  const [submittingAuth, setSubmittingAuth] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [actionMessage, setActionMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [pendingAction, setPendingAction] = useState<
    'cache' | 'ratelimit' | 'health' | null
  >(null);
  const [confirmAction, setConfirmAction] = useState<
    'cache' | 'ratelimit' | null
  >(null);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [copiedGeneratedKey, setCopiedGeneratedKey] = useState(false);
  const [healthPingResult, setHealthPingResult] = useState<string | null>(null);

  const fetchServerStatus = useCallback(async () => {
    setStatusLoading(true);
    setStatusError(null);
    try {
      const res = await fetch('/api/admin/status', {
        method: 'GET',
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Python backend is unreachable.');
      }
      setServerStatus(data as AdminStatusResponse);
    } catch (err) {
      setStatusError(
        err instanceof Error
          ? err.message
          : 'Unable to connect to the internal Python backend.'
      );
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/admin/status', {
          method: 'GET',
          cache: 'no-store',
        });
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          throw new Error(data?.error || 'Python backend is unreachable.');
        }
        setServerStatus(data as AdminStatusResponse);
        setStatusError(null);
      } catch (err) {
        if (!active) return;
        setStatusError(
          err instanceof Error
            ? err.message
            : 'Unable to connect to the internal Python backend.'
        );
      } finally {
        if (active) {
          setStatusLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const loadOverview = useCallback(
    async (apiKey: string, isInitialUnlock = false): Promise<boolean> => {
      if (isInitialUnlock) {
        setSubmittingAuth(true);
        setAuthError(null);
      } else {
        setRefreshing(true);
      }

      try {
        const res = await fetch('/api/admin/overview', {
          method: 'GET',
          headers: {
            'X-API-Key': apiKey,
          },
          cache: 'no-store',
        });
        const data = await res.json();
        if (res.status === 401) {
          setActiveKey(null);
          setOverview(null);
          setAuthError(
            data?.error || 'Invalid X-API-Key. Please check your key and retry.'
          );
          if (data?.needsSetup) {
            void fetchServerStatus();
          }
          return false;
        }
        if (!res.ok) {
          throw new Error(
            data?.error || `Backend returned status ${res.status}.`
          );
        }

        setOverview(data as AdminOverviewResponse);
        setActiveKey(apiKey);
        setKeyInput('');
        setConfirmKeyInput('');
        setAuthError(null);
        return true;
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to load backend dashboard metrics.';
        if (isInitialUnlock) {
          setAuthError(msg);
        } else {
          setActionMessage({ type: 'error', text: msg });
        }
        return false;
      } finally {
        setSubmittingAuth(false);
        setRefreshing(false);
      }
    },
    [fetchServerStatus]
  );

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = keyInput.trim();
    if (!trimmed) {
      setAuthError('Enter your Admin X-API-Key to continue.');
      return;
    }
    await loadOverview(trimmed, true);
  };

  const handleFirstRunSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const trimmed = keyInput.trim();
    if (trimmed.length < 12) {
      setAuthError('Admin X-API-Key must be at least 12 characters long.');
      return;
    }
    if (/\s/.test(trimmed)) {
      setAuthError('Admin X-API-Key cannot contain spaces.');
      return;
    }
    if (trimmed !== confirmKeyInput.trim()) {
      setAuthError('Both X-API-Key fields must match.');
      return;
    }

    setSubmittingAuth(true);
    try {
      const res = await fetch('/api/admin/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminApiKey: trimmed }),
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not save Admin X-API-Key.');
      }

      setServerStatus((prev) =>
        prev
          ? {
              ...prev,
              configured: true,
              mode: 'claimed',
              claimedAt: data.claimedAt || null,
            }
          : prev
      );
      await loadOverview(trimmed, true);
      setActionMessage({
        type: 'success',
        text: 'Admin X-API-Key initialized on the Python backend. Store it safely or set ADMIN_API_KEY in Settings > Secrets before sharing.',
      });
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to initialize Admin key.'
      );
      setSubmittingAuth(false);
    }
  };

  const handleLockDashboard = () => {
    setActiveKey(null);
    setOverview(null);
    setKeyInput('');
    setConfirmKeyInput('');
    setActionMessage(null);
    setConfirmAction(null);
    setHealthPingResult(null);
    void fetchServerStatus();
  };

  const handleAdminPostAction = async (kind: 'cache' | 'ratelimit') => {
    if (!activeKey) return;
    setPendingAction(kind);
    setActionMessage(null);
    setConfirmAction(null);
    const endpoint =
      kind === 'cache'
        ? '/api/admin/cache/clear'
        : '/api/admin/rate-limits/reset';

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'X-API-Key': activeKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
        cache: 'no-store',
      });
      const data = await res.json();
      if (res.status === 401) {
        handleLockDashboard();
        setAuthError('Session locked: X-API-Key is no longer valid.');
        return;
      }
      if (!res.ok) {
        throw new Error(data?.error || 'Action failed.');
      }

      const text =
        kind === 'cache'
          ? `Cleared ${data.clearedEntries ?? 0} cached response(s) from Python memory.`
          : `Reset ${data.clearedClients ?? 0} active per-IP rate-limit bucket(s).`;
      setActionMessage({ type: 'success', text });
      await loadOverview(activeKey, false);
    } catch (err) {
      setActionMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Operation failed.',
      });
    } finally {
      setPendingAction(null);
    }
  };

  const handleLiveHealthProbe = async () => {
    setPendingAction('health');
    setHealthPingResult(null);
    const start = performance.now();
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      const elapsed = Math.round(performance.now() - start);
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Health check failed.');
      }
      setHealthPingResult(
        `200 OK in ${elapsed} ms — ${data.runtime} (port ${data.port ?? 8000}, ${data.activeRequests}/${data.maxConcurrency} active)`
      );
      if (activeKey) {
        void loadOverview(activeKey, false);
      }
    } catch (err) {
      setHealthPingResult(
        err instanceof Error ? `Failed: ${err.message}` : 'Health check failed.'
      );
    } finally {
      setPendingAction(null);
    }
  };

  const handleCopyCurl = async () => {
    const origin =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://nutriscan.brainsmiths.in';
    const cmd = `curl -sS -H "X-API-Key: YOUR_ADMIN_API_KEY" "${origin}/api/admin/overview"`;
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCurl(true);
      setTimeout(() => setCopiedCurl(false), 2000);
    } catch {
      setActionMessage({
        type: 'error',
        text: 'Clipboard access was blocked by the browser.',
      });
    }
  };

  const handleGenerateKey = async () => {
    const generated = generateStrongAdminKey();
    setKeyInput(generated);
    setConfirmKeyInput(generated);
    setShowKey(true);
    try {
      await navigator.clipboard.writeText(generated);
      setCopiedGeneratedKey(true);
      setTimeout(() => setCopiedGeneratedKey(false), 2500);
    } catch {
      // Clipboard optional; key is already visible in input
    }
  };

  return (
    <div className="min-h-screen bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface flex flex-col">
      <a
        href="#admin-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-light-primary focus:text-light-on-primary text-sm font-medium"
      >
        Skip to admin console
      </a>

      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface/95 dark:bg-dark-surface/95 backdrop-blur">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="flex items-center gap-2.5 group shrink-0"
              aria-label="Back to NutriScan"
            >
              <span className="w-9 h-9 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary flex items-center justify-center">
                <Leaf className="w-5 h-5" aria-hidden="true" />
              </span>
              <span className="font-display font-semibold tracking-tight text-base">
                NutriScan
              </span>
            </Link>
            <span
              className="text-light-outline-variant dark:text-dark-outline-variant"
              aria-hidden="true"
            >
              /
            </span>
            <span className="font-mono text-sm font-medium truncate">
              /api
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">App</span>
            </Link>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="p-2 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors"
            >
              <Sun className="w-4 h-4 hidden dark:block" aria-hidden="true" />
              <Moon className="w-4 h-4 block dark:hidden" aria-hidden="true" />
            </button>

            {activeKey && (
              <>
                <button
                  type="button"
                  onClick={() => void loadOverview(activeKey, false)}
                  disabled={refreshing}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-light-outline-variant dark:border-dark-outline-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors disabled:opacity-60"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span className="hidden sm:inline">Refresh</span>
                </button>
                <button
                  type="button"
                  onClick={handleLockDashboard}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary hover:opacity-90 transition-opacity"
                >
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Lock</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Main Body */}
      <main id="admin-main" className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8">
        {statusLoading ? (
          <div className="max-w-md mx-auto mt-12 p-8 rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low text-center">
            <Loader2 className="w-6 h-6 animate-spin mx-auto mb-3 text-light-primary dark:text-dark-primary" />
            <p className="text-sm font-medium">
              Connecting to internal Python backend…
            </p>
          </div>
        ) : statusError ? (
          <div className="max-w-lg mx-auto mt-12 p-6 rounded-2xl border border-error/40 bg-light-surface-container-low dark:bg-dark-surface-container-low space-y-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-error shrink-0 mt-0.5" />
              <div>
                <h1 className="font-display font-semibold text-base">
                  Python Backend Unavailable
                </h1>
                <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                  {statusError}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void fetchServerStatus()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary hover:opacity-90"
            >
              <RefreshCw className="w-4 h-4" />
              Retry Connection
            </button>
          </div>
        ) : !activeKey || !overview ? (
          /* X-API-Key Gate or First-Run Setup */
          <div className="max-w-md mx-auto mt-6 sm:mt-12">
            <div className="rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-6 sm:p-8 shadow-sm">
              <div className="flex items-center gap-3 mb-5">
                <div className="w-11 h-11 rounded-xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-center">
                  <KeyRound
                    className="w-5 h-5 text-light-primary dark:text-dark-primary"
                    aria-hidden="true"
                  />
                </div>
                <div>
                  <h1 className="font-display font-semibold text-lg leading-tight">
                    {serverStatus?.mode === 'unclaimed'
                      ? 'Set Admin X-API-Key'
                      : 'Backend Admin Access'}
                  </h1>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5 font-mono">
                    {serverStatus?.runtime || 'python3'} · internal :
                    {serverStatus?.port || 8001} → /api
                  </p>
                </div>
              </div>

              {serverStatus?.mode === 'unclaimed' ? (
                <form onSubmit={handleFirstRunSetup} className="space-y-4">
                  <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                    No <code className="font-mono text-xs">ADMIN_API_KEY</code>{' '}
                    environment secret is set yet. Create your first-run admin
                    key below to protect the <code className="font-mono text-xs">/api</code>{' '}
                    dashboard.
                  </p>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="setup-x-api-key"
                        className="block text-xs font-medium uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant"
                      >
                        New Admin X-API-Key
                      </label>
                      <button
                        type="button"
                        onClick={() => void handleGenerateKey()}
                        className="text-xs font-medium text-light-primary dark:text-dark-primary hover:underline"
                      >
                        {copiedGeneratedKey
                          ? 'Generated & copied'
                          : 'Generate strong key'}
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="setup-x-api-key"
                        type={showKey ? 'text' : 'password'}
                        value={keyInput}
                        onChange={(e) => setKeyInput(e.target.value)}
                        placeholder="Minimum 12 characters, no spaces"
                        autoComplete="new-password"
                        required
                        minLength={12}
                        maxLength={128}
                        className="w-full rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface px-3.5 py-2.5 pr-10 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-light-primary dark:focus:ring-dark-primary"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((prev) => !prev)}
                        aria-label={showKey ? 'Hide key' : 'Show key'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface"
                      >
                        {showKey ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="confirm-x-api-key"
                      className="block text-xs font-medium uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant"
                    >
                      Confirm X-API-Key
                    </label>
                    <input
                      id="confirm-x-api-key"
                      type={showKey ? 'text' : 'password'}
                      value={confirmKeyInput}
                      onChange={(e) => setConfirmKeyInput(e.target.value)}
                      placeholder="Re-enter your Admin X-API-Key"
                      autoComplete="new-password"
                      required
                      minLength={12}
                      maxLength={128}
                      className="w-full rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-light-primary dark:focus:ring-dark-primary"
                    />
                  </div>

                  {authError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-error/40 bg-error/10 px-3.5 py-2.5 text-xs text-error"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{authError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submittingAuth}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-2.5 text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-60"
                  >
                    {submittingAuth ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Configuring Python Backend…
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="w-4 h-4" />
                        Save Key & Enter Dashboard
                      </>
                    )}
                  </button>

                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                    For production deployments, also set{' '}
                    <code className="font-mono">ADMIN_API_KEY</code> in your
                    hosting Secrets so the key persists across server restarts.
                  </p>
                </form>
              ) : (
                <form onSubmit={handleUnlockSubmit} className="space-y-4">
                  <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                    Enter the server <code className="font-mono text-xs">X-API-Key</code>{' '}
                    to inspect live Python backend metrics, concurrency, cache,
                    and rate limits.
                  </p>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="admin-x-api-key"
                      className="block text-xs font-medium uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant"
                    >
                      X-API-Key
                    </label>
                    <div className="relative">
                      <input
                        id="admin-x-api-key"
                        type={showKey ? 'text' : 'password'}
                        value={keyInput}
                        onChange={(e) => setKeyInput(e.target.value)}
                        placeholder="Enter Admin X-API-Key"
                        autoComplete="off"
                        required
                        className="w-full rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface px-3.5 py-2.5 pr-10 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-light-primary dark:focus:ring-dark-primary"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((prev) => !prev)}
                        aria-label={showKey ? 'Hide key' : 'Show key'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface"
                      >
                        {showKey ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {authError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-error/40 bg-error/10 px-3.5 py-2.5 text-xs text-error"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{authError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submittingAuth}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary px-4 py-2.5 text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-60"
                  >
                    {submittingAuth ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Verifying Key…
                      </>
                    ) : (
                      <>
                        <KeyRound className="w-4 h-4" />
                        Enter Dashboard
                      </>
                    )}
                  </button>

                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Verified strictly on the Python server (internal port{' '}
                    {serverStatus?.port || 8001}). Keys are held in memory only
                    and cleared when you lock or leave this page.
                  </p>
                </form>
              )}
            </div>
          </div>
        ) : (
          /* Unlocked Admin Dashboard */
          <div className="space-y-6">
            {/* Title & Mode Strip */}
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div>
                <h1 className="font-display font-semibold text-2xl tracking-tight">
                  Python Backend Dashboard
                </h1>
                <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                  Embedded <span className="font-mono">{overview.runtime}</span>{' '}
                  listening on{' '}
                  <span className="font-mono">
                    {overview.host}:{overview.port}
                  </span>{' '}
                  and routed at <span className="font-mono">/api/*</span>.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                <span className="px-2.5 py-1 rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low">
                  Auth: {overview.authMode === 'env' ? 'ENV ADMIN_API_KEY' : 'Claimed In-Memory Key'}
                </span>
                <span className="px-2.5 py-1 rounded-md border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low">
                  AI Key: {overview.geminiConfigured ? 'Configured' : 'Missing'}
                </span>
              </div>
            </div>

            {actionMessage && (
              <div
                role="status"
                className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
                  actionMessage.type === 'success'
                    ? 'border-success/40 bg-success/10 text-success'
                    : 'border-error/40 bg-error/10 text-error'
                }`}
              >
                {actionMessage.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{actionMessage.text}</span>
              </div>
            )}

            {/* 4 Key Operational Metric Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-5">
                <div className="flex items-center justify-between text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <span>Runtime & Port</span>
                  <Server className="w-4 h-4" aria-hidden="true" />
                </div>
                <p className="font-mono font-semibold text-xl mt-2">
                  :{overview.port}
                </p>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                  {overview.runtime} · Uptime{' '}
                  {formatUptime(overview.metrics.uptimeSeconds)}
                </p>
              </div>

              <div className="rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-5">
                <div className="flex items-center justify-between text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <span>Concurrency</span>
                  <Cpu className="w-4 h-4" aria-hidden="true" />
                </div>
                <p className="font-mono font-semibold text-xl mt-2">
                  {overview.concurrency.activeRequests} /{' '}
                  {overview.concurrency.maxConcurrency}
                </p>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                  Peak simultaneous: {overview.metrics.peakConcurrency}
                </p>
              </div>

              <div className="rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-5">
                <div className="flex items-center justify-between text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <span>TTL Response Cache</span>
                  <Database className="w-4 h-4" aria-hidden="true" />
                </div>
                <p className="font-mono font-semibold text-xl mt-2">
                  {overview.cache.entries} / {overview.cache.maxEntries}
                </p>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                  Hit rate: {overview.cache.hitRatePct}% ({overview.cache.hits}{' '}
                  hits / {overview.cache.misses} misses)
                </p>
              </div>

              <div className="rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-5">
                <div className="flex items-center justify-between text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  <span>Traffic & Limits</span>
                  <Gauge className="w-4 h-4" aria-hidden="true" />
                </div>
                <p className="font-mono font-semibold text-xl mt-2">
                  {overview.metrics.totalRequests} req
                </p>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                  {overview.metrics.totalErrors} errors ·{' '}
                  {overview.rateLimiter.activeClients} active IP window(s)
                </p>
              </div>
            </div>

            {/* Admin Actions Bar */}
            <section
              aria-label="Backend controls"
              className="rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-5 space-y-4"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-semibold text-base">
                    Backend Controls
                  </h2>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Gateway:{' '}
                    <code className="font-mono">
                      {overview.aiBaseUrl ||
                        'https://api.groq.com/openai/v1/chat/completions'}
                    </code>{' '}
                    {overview.visionModel ? (
                      <>
                        · Vision:{' '}
                        <code className="font-mono">{overview.visionModel}</code>{' '}
                      </>
                    ) : null}
                    · Text:{' '}
                    <code className="font-mono">{overview.primaryModel}</code> ·
                    Fallback:{' '}
                    <code className="font-mono">{overview.fallbackModel}</code>{' '}
                    · Rate limit:{' '}
                    {overview.rateLimiter.maxRequestsPerWindow} req /{' '}
                    {overview.rateLimiter.windowSeconds}s per IP
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleLiveHealthProbe()}
                    disabled={pendingAction !== null}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors disabled:opacity-60"
                  >
                    <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                    Test /api/health
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyCurl()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors"
                  >
                    {copiedCurl ? (
                      <Check className="w-3.5 h-3.5 text-success" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedCurl ? 'Copied curl' : 'Copy curl'}
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setConfirmAction((prev) =>
                        prev === 'cache' ? null : 'cache'
                      )
                    }
                    disabled={pendingAction !== null}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors disabled:opacity-60"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Flush Cache
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setConfirmAction((prev) =>
                        prev === 'ratelimit' ? null : 'ratelimit'
                      )
                    }
                    disabled={pendingAction !== null}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors disabled:opacity-60"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Reset Rate Limits
                  </button>
                </div>
              </div>

              {confirmAction && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-xs">
                  <span>
                    {confirmAction === 'cache'
                      ? 'Confirm flushing all cached food and medical-check responses from Python memory?'
                      : 'Confirm clearing all active per-IP rate-limiter windows?'}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmAction(null)}
                      className="px-3 py-1.5 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface font-medium"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleAdminPostAction(confirmAction)}
                      disabled={pendingAction !== null}
                      className="px-3 py-1.5 rounded-lg bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary font-medium"
                    >
                      {pendingAction ? 'Working…' : 'Confirm'}
                    </button>
                  </div>
                </div>
              )}

              {healthPingResult && (
                <div className="flex items-center gap-2 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface px-3.5 py-2.5 font-mono text-xs">
                  <Terminal className="w-3.5 h-3.5 shrink-0 text-light-primary dark:text-dark-primary" />
                  <span>{healthPingResult}</span>
                </div>
              )}
            </section>

            {/* Endpoint Traffic & Recent Activity */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Endpoint Metrics */}
              <section className="rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-5">
                <div className="flex items-center gap-2 mb-4">
                  <Activity className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                  <h2 className="font-display font-semibold text-base">
                    Endpoint Performance
                  </h2>
                </div>
                {overview.metrics.endpoints.length === 0 ? (
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant py-6 text-center">
                    No API traffic recorded yet since backend startup.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          <th className="pb-2 font-medium">Endpoint</th>
                          <th className="pb-2 font-medium text-right">Hits</th>
                          <th className="pb-2 font-medium text-right">Errors</th>
                          <th className="pb-2 font-medium text-right">Avg ms</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60 font-mono">
                        {overview.metrics.endpoints.map((ep) => (
                          <tr key={ep.path}>
                            <td className="py-2 pr-3 break-all">{ep.path}</td>
                            <td className="py-2 text-right">{ep.hits}</td>
                            <td className="py-2 text-right">{ep.errors}</td>
                            <td className="py-2 text-right">
                              {ep.avgLatencyMs}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Recent Activity */}
              <section className="rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-5">
                <div className="flex items-center gap-2 mb-4">
                  <Terminal className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                  <h2 className="font-display font-semibold text-base">
                    Recent Backend Activity
                  </h2>
                </div>
                {overview.metrics.recentActivity.length === 0 ? (
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant py-6 text-center">
                    Recent requests will appear here (sanitized, zero PII).
                  </p>
                ) : (
                  <div className="overflow-x-auto max-h-72 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          <th className="pb-2 font-medium">Method</th>
                          <th className="pb-2 font-medium">Path</th>
                          <th className="pb-2 font-medium text-right">Status</th>
                          <th className="pb-2 font-medium text-right">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60 font-mono">
                        {overview.metrics.recentActivity.map((row, idx) => (
                          <tr key={`${row.timestamp}-${idx}`}>
                            <td className="py-2 pr-2 font-semibold">
                              {row.method}
                            </td>
                            <td className="py-2 pr-2 break-all">{row.path}</td>
                            <td
                              className={`py-2 text-right font-semibold ${
                                row.status >= 400
                                  ? 'text-error'
                                  : 'text-success'
                              }`}
                            >
                              {row.status}
                            </td>
                            <td className="py-2 text-right">
                              {row.durationMs} ms
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>

            {/* Complete Python API Catalog */}
            <section className="rounded-2xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-5">
              <h2 className="font-display font-semibold text-base mb-4">
                Registered Python Backend Routes (Internal :{overview.port} → /api)
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      <th className="pb-2 font-medium">Method</th>
                      <th className="pb-2 font-medium">Route</th>
                      <th className="pb-2 font-medium">Auth</th>
                      <th className="pb-2 font-medium">Purpose</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-light-outline-variant/60 dark:divide-dark-outline-variant/60">
                    {overview.catalog.map((item) => (
                      <tr key={`${item.method}-${item.path}`}>
                        <td className="py-2.5 pr-3 font-mono font-semibold">
                          {item.method}
                        </td>
                        <td className="py-2.5 pr-3 font-mono break-all">
                          {item.path}
                        </td>
                        <td className="py-2.5 pr-3 font-mono">{item.auth}</td>
                        <td className="py-2.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {item.purpose}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
