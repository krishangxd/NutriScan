'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  HelpCircle,
  History,
  Loader2,
  Package,
  ScanLine,
  ShieldAlert,
  ThermometerSnowflake,
  XCircle,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { FoodImage } from '@/components/FoodImage';
import { useNutriScan } from '@/components/NutriScanProvider';
import {
  getFoodItemById,
  getScanAssessmentById,
  listScansForFoodItem,
} from '@/src/lib/firestore-repository';
import {
  formatCategoryLabel,
  formatRelativeDate,
  formatSuitabilityLabel,
  type NutriFoodItem,
  type NutriScanAssessment,
} from '@/src/lib/types';

function AnalysisContent() {
  const searchParams = useSearchParams();
  const requestedItemId = searchParams.get('itemId');
  const requestedScanId = searchParams.get('scanId');

  const { firebaseUser, foodItems } = useNutriScan();

  const [item, setItem] = useState<NutriFoodItem | null>(null);
  const [scan, setScan] = useState<NutriScanAssessment | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedStorage, setCopiedStorage] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!firebaseUser) return;
      setLoading(true);
      setError(null);

      try {
        let targetItemId = requestedItemId;
        if (!targetItemId) {
          const firstScanned = foodItems.find((i) => i.scanCount > 0);
          targetItemId = firstScanned?.id || null;
        }

        if (!targetItemId) {
          if (active) {
            setItem(null);
            setScan(null);
          }
          return;
        }

        const loadedItem =
          foodItems.find((i) => i.id === targetItemId) ||
          (await getFoodItemById(firebaseUser.uid, targetItemId));

        if (!loadedItem) {
          if (active) {
            setItem(null);
            setScan(null);
          }
          return;
        }

        let loadedScan: NutriScanAssessment | null = null;
        if (requestedScanId) {
          loadedScan = await getScanAssessmentById(
            firebaseUser.uid,
            loadedItem.id,
            requestedScanId
          );
        }
        if (!loadedScan) {
          const history = await listScansForFoodItem(
            firebaseUser.uid,
            loadedItem.id
          );
          loadedScan = history[0] || null;
        }

        if (active) {
          setItem(loadedItem);
          setScan(loadedScan);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to load food condition assessment.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [firebaseUser, foodItems, requestedItemId, requestedScanId]);

  const handleCopyStorage = async () => {
    if (!scan) return;
    try {
      await navigator.clipboard.writeText(scan.storageRecommendation);
      setCopiedStorage(true);
      setTimeout(() => setCopiedStorage(false), 2000);
    } catch {
      // Clipboard may be restricted inside iframes
    }
  };

  if (loading) {
    return (
      <AppShell>
        <div className="flex items-center justify-center py-24 text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading food condition assessment...</span>
        </div>
      </AppShell>
    );
  }

  if (error || !item || !scan) {
    return (
      <AppShell>
        <div className="max-w-lg mx-auto py-16 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container flex items-center justify-center mx-auto">
            <ScanLine className="w-6 h-6 text-light-primary dark:text-dark-primary" />
          </div>
          <h1 className="font-headline text-2xl font-bold">
            {error ? 'Could not load assessment' : 'No assessment selected'}
          </h1>
          <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {error ||
              'Scan a food item first to inspect its visible condition, freshness estimate, and uncertainty.'}
          </p>
          <Link
            href="/scanner"
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold inline-flex items-center gap-2"
          >
            <ScanLine className="w-4 h-4" />
            <span>Open Food Scanner</span>
          </Link>
        </div>
      </AppShell>
    );
  }

  const suitabilityBanner =
    scan.suitabilityStatus === 'do_not_recommend'
      ? {
          bg: 'bg-light-error-container/75 dark:bg-dark-error-container/75 border-light-error/30 dark:border-dark-error/30 text-light-on-error-container dark:text-dark-on-error-container',
          label: 'Do Not Recommend for Cooking',
          detail:
            'Visible abnormalities or deterioration cues were observed. Smart Kitchen excludes this item from recipe recommendations.',
        }
      : scan.suitabilityStatus === 'inspect_carefully'
        ? {
            bg: 'bg-warning/12 border-warning/30 text-warning',
            label: 'Inspect Carefully Before Use',
            detail:
              'Check smell, texture, and interior condition before consuming. Excluded from automatic Smart Kitchen picks until rescanned as suitable.',
          }
        : {
            bg: 'bg-success/12 border-success/30 text-success',
            label: 'Visibly Suitable for Use',
            detail:
              'No concerning surface abnormalities were detected in this photograph. Still verify smell and storage history before eating.',
          };

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href={`/my-food/${item.id}`}
              className="w-10 h-10 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition"
              aria-label="Open food details"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-light-secondary dark:text-dark-secondary">
                Food Condition Assessment · {formatRelativeDate(scan.createdAt)}
              </p>
              <h1 className="font-headline text-2xl sm:text-3xl font-bold">
                {scan.detectedName}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href={`/scanner?rescanItemId=${encodeURIComponent(item.id)}`}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span>Rescan Item</span>
            </Link>
            <Link
              href={`/my-food/${item.id}`}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Package className="w-3.5 h-3.5" />
              <span>Open in My Food</span>
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Column: Photo + Context Summary */}
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-3xl overflow-hidden border border-light-outline-variant/45 dark:border-dark-outline-variant/45 bg-light-surface-container-lowest dark:bg-dark-surface-container-low">
              <FoodImage
                photoId={scan.photoId || item.photoId}
                alt={scan.detectedName}
                fallbackLabel={scan.detectedName}
                className="w-full aspect-[4/3] object-cover"
              />
              <div className="p-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold">
                  {formatCategoryLabel(scan.detectedCategory)}
                </span>
                {scan.caloriesNote ? (
                  <span className="font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {scan.caloriesNote}
                  </span>
                ) : null}
              </div>
            </div>

            {/* Saved Record Summary */}
            <div className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-success text-sm font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Saved in My Food</span>
                </span>
                <span className="text-xs font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {item.scanCount} scan{item.scanCount === 1 ? '' : 's'}
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-2.5 text-xs pt-1">
                <div className="p-2.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container">
                  <dt className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Storage
                  </dt>
                  <dd className="font-semibold mt-0.5">{item.storageLocation}</dd>
                </div>
                <div className="p-2.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container">
                  <dt className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Quantity
                  </dt>
                  <dd className="font-semibold mt-0.5">
                    {item.quantityAmount} {item.quantityUnit}
                  </dd>
                </div>
                {scan.contextPurchaseDate ? (
                  <div className="p-2.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container">
                    <dt className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Purchased
                    </dt>
                    <dd className="font-mono font-medium mt-0.5">
                      {scan.contextPurchaseDate}
                    </dd>
                  </div>
                ) : null}
                {scan.contextOpeningDate ? (
                  <div className="p-2.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container">
                    <dt className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      Opened
                    </dt>
                    <dd className="font-mono font-medium mt-0.5">
                      {scan.contextOpeningDate}
                    </dd>
                  </div>
                ) : null}
              </dl>

              <Link
                href={`/my-food/${item.id}`}
                className="w-full min-h-[42px] px-4 py-2 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition"
              >
                <History className="w-3.5 h-3.5" />
                <span>View Full Scan History & Edit Item</span>
              </Link>
            </div>
          </div>

          {/* Right Column: Explicit 3-Way Separation */}
          <div className="lg:col-span-7 space-y-4">
            <div className={`p-4 rounded-2xl border ${suitabilityBanner.bg}`}>
              <p className="font-semibold text-sm">{suitabilityBanner.label}</p>
              <p className="text-xs mt-1 opacity-90 leading-relaxed">
                {suitabilityBanner.detail}
              </p>
            </div>

            {/* 1. Visible Condition */}
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Eye className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                  <h2 className="font-headline font-semibold text-base">
                    1. Visible Condition
                  </h2>
                </div>
                <span className="text-xs font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Surface only
                </span>
              </div>

              <p className="text-sm leading-relaxed">{scan.visibleCondition}</p>

              {scan.abnormalities.length > 0 ? (
                <div className="pt-1 space-y-1.5">
                  <p className="text-xs font-semibold text-warning">
                    Visible cues noted:
                  </p>
                  <ul className="space-y-1">
                    {scan.abnormalities.map((cue) => (
                      <li
                        key={cue}
                        className="text-xs flex items-start gap-2 text-light-on-surface-variant dark:text-dark-on-surface-variant"
                      >
                        <AlertTriangle className="w-3.5 h-3.5 text-warning shrink-0 mt-0.5" />
                        <span>{cue}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <p className="text-xs text-success flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    No mold-like patches, severe bruising, or visible surface
                    damage detected.
                  </span>
                </p>
              )}
            </section>

            {/* 2. Estimated Freshness */}
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-headline font-semibold text-base">
                  2. Estimated Freshness
                </h2>
                <span className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container">
                  {formatSuitabilityLabel(scan.suitabilityStatus)}
                </span>
              </div>

              <p className="font-mono text-sm font-semibold">
                {scan.estimatedFreshness}
              </p>

              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Confidence ({scan.uncertaintyLevel} uncertainty)
                  </span>
                  <span className="font-mono font-semibold">
                    {scan.confidenceScore}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high overflow-hidden">
                  <div
                    className="h-full rounded-full bg-light-primary dark:bg-dark-primary transition-all"
                    style={{ width: `${scan.confidenceScore}%` }}
                  />
                </div>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                  {scan.uncertaintyNote}
                </p>
              </div>
            </section>

            {/* Storage Recommendation */}
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ThermometerSnowflake className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                  <h2 className="font-headline font-semibold text-base">
                    Storage Recommendation
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyStorage()}
                  className="text-xs font-medium text-light-primary dark:text-dark-primary inline-flex items-center gap-1 hover:underline cursor-pointer"
                >
                  {copiedStorage ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                {scan.storageRecommendation}
              </p>
            </section>

            {/* 3. Actual Food Safety & Model Capabilities */}
            <section className="rounded-3xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 space-y-4">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-5 h-5 text-warning shrink-0 mt-0.5" />
                <div>
                  <h2 className="font-headline font-semibold text-base">
                    3. Actual Food Safety & Model Boundaries
                  </h2>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5 leading-relaxed">
                    A photograph can never guarantee that food is safe to eat.
                    Always inspect smell, texture, temperature history, and
                    packaging seals before consumption.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                <div className="p-3.5 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container space-y-2">
                  <p className="font-semibold text-success flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Can Determine Visually</span>
                  </p>
                  <ul className="space-y-1.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {scan.canDetermine.map((line) => (
                      <li key={line} className="leading-relaxed">
                        • {line}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="p-3.5 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container space-y-2">
                  <p className="font-semibold text-light-error dark:text-dark-error flex items-center gap-1.5">
                    <XCircle className="w-3.5 h-3.5" />
                    <span>Cannot Determine From a Photo</span>
                  </p>
                  <ul className="space-y-1.5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {scan.cannotDetermine.map((line) => (
                      <li key={line} className="leading-relaxed">
                        • {line}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="flex items-center gap-1.5 text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Estimates are informational and not scientifically validated
                  laboratory freshness tests.
                </span>
              </div>
            </section>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

export default function AnalysisPage() {
  return (
    <Suspense
      fallback={
        <AppShell>
          <div className="flex items-center justify-center py-20 text-sm gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>Loading assessment...</span>
          </div>
        </AppShell>
      }
    >
      <AnalysisContent />
    </Suspense>
  );
}
