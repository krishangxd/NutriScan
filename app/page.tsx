'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Camera,
  ChefHat,
  HeartPulse,
  Package,
  Plus,
  RefreshCw,
  ScanLine,
  ShieldCheck,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { FoodImage } from '@/components/FoodImage';
import { useNutriScan } from '@/components/NutriScanProvider';
import {
  formatCategoryLabel,
  formatRelativeDate,
  formatSuitabilityLabel,
} from '@/src/lib/types';

export default function HomePage() {
  const {
    account,
    privateInfo,
    nutritionProfile,
    foodItems,
    recipes,
    dataLoading,
    refreshWorkspace,
  } = useNutriScan();

  const stats = useMemo(() => {
    const active = foodItems.filter((i) => i.consumptionStatus === 'active');
    const attention = active.filter(
      (i) =>
        i.latestSuitability === 'inspect_carefully' ||
        i.latestSuitability === 'do_not_recommend'
    );
    const consumed = foodItems.filter(
      (i) => i.consumptionStatus === 'consumed'
    );
    const discarded = foodItems.filter(
      (i) => i.consumptionStatus === 'discarded'
    );
    const totalScans = foodItems.reduce((sum, i) => sum + (i.scanCount || 0), 0);
    const favoriteRecipes = recipes.filter((r) => r.isFavorite).length;
    return {
      totalActive: active.length,
      attentionCount: attention.length,
      consumedCount: consumed.length,
      discardedCount: discarded.length,
      totalScans,
      savedRecipesCount: recipes.length,
      favoriteRecipesCount: favoriteRecipes,
    };
  }, [foodItems, recipes]);

  const recentScannedItems = useMemo(
    () => foodItems.filter((i) => i.scanCount > 0).slice(0, 6),
    [foodItems]
  );

  const firstName = (account?.displayName || privateInfo?.email || 'there')
    .split(/[\s@]+/)[0]
    .trim();

  return (
    <AppShell>
      <div className="space-y-8">
        {/* Hero Header & Live Kitchen Snapshot */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-7 rounded-3xl bg-light-primary dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-2.5">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] opacity-80">
                Your food. Your health. Your intelligence.
              </p>
              <h1 className="font-headline text-3xl sm:text-4xl font-bold tracking-tight leading-tight">
                Welcome back, {firstName}.
              </h1>
              <p className="text-sm sm:text-base opacity-85 max-w-lg leading-relaxed">
                Scan a food photo for fast freshness estimates, approximate
                nutrients, and medical condition suitability — then cook recipes
                strictly matched to your kitchen and dietary profile.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/scanner"
                className="min-h-[48px] px-5 py-3 rounded-xl bg-light-surface-container-lowest dark:bg-dark-primary text-light-primary dark:text-dark-on-primary font-semibold text-sm inline-flex items-center gap-2.5 hover:opacity-95 transition shadow-sm"
              >
                <Camera className="w-4 h-4" />
                <span>Scan Food</span>
              </Link>
              <Link
                href="/my-food?add=true"
                className="min-h-[48px] px-4 py-3 rounded-xl bg-white/12 hover:bg-white/20 text-current font-medium text-sm inline-flex items-center gap-2 transition"
              >
                <Plus className="w-4 h-4" />
                <span>Add Manually</span>
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-6 flex flex-col justify-between gap-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-headline font-semibold text-base">
                  Kitchen Snapshot
                </h2>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                  Live totals synced to your private account
                </p>
              </div>
              <button
                type="button"
                onClick={() => void refreshWorkspace()}
                aria-label="Refresh dashboard"
                className="w-9 h-9 rounded-xl flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
              >
                <RefreshCw
                  className={`w-4 h-4 ${dataLoading ? 'animate-spin' : ''}`}
                />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Link
                href="/my-food"
                className="p-4 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high transition"
              >
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Active Items
                </p>
                <p className="font-mono text-2xl font-semibold mt-1 tabular-nums">
                  {stats.totalActive}
                </p>
              </Link>
              <Link
                href="/my-food"
                className="p-4 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high transition"
              >
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Needs Inspection
                </p>
                <p className="font-mono text-2xl font-semibold mt-1 text-warning tabular-nums">
                  {stats.attentionCount}
                </p>
              </Link>
              <Link
                href="/kitchen"
                className="p-4 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high transition"
              >
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Kitchen Recipes
                </p>
                <p className="font-mono text-2xl font-semibold mt-1 tabular-nums">
                  {stats.savedRecipesCount}
                </p>
              </Link>
              <div className="p-4 rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container">
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Total Scans
                </p>
                <p className="font-mono text-2xl font-semibold mt-1 tabular-nums">
                  {stats.totalScans}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant pt-1 border-t border-light-outline-variant/35 dark:border-dark-outline-variant/35">
              <span>
                Consumed:{' '}
                <strong className="font-mono">{stats.consumedCount}</strong> ·
                Discarded:{' '}
                <strong className="font-mono">{stats.discardedCount}</strong>
              </span>
              <Link
                href="/my-food"
                className="font-semibold text-light-primary dark:text-dark-primary inline-flex items-center gap-1 hover:underline"
              >
                <span>My Food</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </section>

        {/* Connected Modules */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Link
            href="/kitchen"
            className="group p-5 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 hover:border-light-primary/40 dark:hover:border-dark-primary/40 transition flex items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3.5">
              <span className="w-11 h-11 rounded-2xl bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container flex items-center justify-center shrink-0">
                <ChefHat className="w-5 h-5" />
              </span>
              <div>
                <h2 className="font-headline font-semibold text-base">
                  Smart Kitchen
                </h2>
                <p className="text-xs sm:text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                  Balance Health and Taste priorities independently using
                  suitable items from your pantry.
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-light-on-surface-variant dark:text-dark-on-surface-variant group-hover:translate-x-0.5 transition shrink-0" />
          </Link>

          <Link
            href="/nutrition"
            className="group p-5 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 hover:border-light-primary/40 dark:hover:border-dark-primary/40 transition flex items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3.5">
              <span className="w-11 h-11 rounded-2xl bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container flex items-center justify-center shrink-0">
                <HeartPulse className="w-5 h-5" />
              </span>
              <div>
                <h2 className="font-headline font-semibold text-base">
                  Personal Nutrition
                </h2>
                <p className="text-xs sm:text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                  {nutritionProfile?.enabled
                    ? `Active profile · ${nutritionProfile.medicalConditions.length} condition(s) · ${nutritionProfile.allergies.length} allergen guard(s).`
                    : 'Set dietary preferences, allergies, and medical conditions for scans and recipes.'}
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-light-on-surface-variant dark:text-dark-on-surface-variant group-hover:translate-x-0.5 transition shrink-0" />
          </Link>
        </section>

        {/* Recent Food Assessments */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-headline text-xl font-semibold">
                Recent Assessments
              </h2>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                Every visual check records visible condition, estimated
                freshness, and uncertainty separately.
              </p>
            </div>
            <Link
              href="/scanner"
              className="text-sm font-semibold text-light-primary dark:text-dark-primary hover:underline inline-flex items-center gap-1"
            >
              <span>New Scan</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {dataLoading && foodItems.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4" aria-busy="true">
              {[1, 2].map((n) => (
                <div
                  key={n}
                  className="p-4 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 flex items-center gap-4"
                >
                  <div className="w-20 h-20 rounded-xl bg-light-surface-container dark:bg-dark-surface-container skeleton-block shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-1/2 rounded bg-light-surface-container dark:bg-dark-surface-container skeleton-block" />
                    <div className="h-3 w-full rounded bg-light-surface-container dark:bg-dark-surface-container skeleton-block" />
                    <div className="h-3 w-2/3 rounded bg-light-surface-container dark:bg-dark-surface-container skeleton-block" />
                  </div>
                </div>
              ))}
            </div>
          ) : recentScannedItems.length === 0 ? (
            <div className="rounded-3xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-dashed border-light-outline-variant dark:border-dark-outline-variant p-8 sm:p-10 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container text-light-primary dark:text-dark-primary flex items-center justify-center mx-auto border border-light-outline-variant/40 dark:border-dark-outline-variant/40">
                <ScanLine className="w-6 h-6" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <h3 className="font-headline font-semibold text-lg">
                  No scans recorded yet
                </h3>
                <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Capture a photo of produce, dairy, bakery, or pantry items to
                  build your real kitchen inventory.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <Link
                  href="/scanner"
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-sm font-semibold inline-flex items-center gap-2"
                >
                  <Camera className="w-4 h-4" />
                  <span>Scan Your First Item</span>
                </Link>
                <Link
                  href="/my-food?add=true"
                  className="min-h-[44px] px-4 py-2.5 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant text-sm font-medium inline-flex items-center gap-2"
                >
                  <Package className="w-4 h-4" />
                  <span>Add Manually</span>
                </Link>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {recentScannedItems.map((item) => {
                const suitabilityStyle =
                  item.latestSuitability === 'do_not_recommend'
                    ? 'text-light-error dark:text-dark-error bg-light-error-container/60 dark:bg-dark-error-container/60'
                    : item.latestSuitability === 'inspect_carefully'
                      ? 'text-warning bg-warning/12'
                      : 'text-success bg-success/12';

                return (
                  <Link
                    key={item.id}
                    href={`/analysis?itemId=${encodeURIComponent(item.id)}`}
                    className="group p-4 rounded-2xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 hover:border-light-primary/40 dark:hover:border-dark-primary/40 transition flex items-center gap-4"
                  >
                    <FoodImage
                      photoId={item.photoId}
                      alt={item.name}
                      fallbackLabel={item.name}
                      className="w-20 h-20 rounded-xl object-cover shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-semibold text-sm truncate">
                          {item.name}
                        </h3>
                        <span className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
                          {formatRelativeDate(item.updatedAt)}
                        </span>
                      </div>
                      <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant line-clamp-2">
                        {item.latestConditionSummary}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
                        <span
                          className={`px-2 py-0.5 rounded-md font-semibold ${suitabilityStyle}`}
                        >
                          {formatSuitabilityLabel(item.latestSuitability)}
                        </span>
                        <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono">
                          {item.latestConfidence}% conf.
                        </span>
                        <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                          {formatCategoryLabel(item.category)}
                        </span>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        {/* Transparency Reminder */}
        <section className="rounded-2xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/35 dark:border-dark-outline-variant/35 p-4 flex items-start gap-3 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
          <ShieldCheck className="w-4 h-4 text-light-primary dark:text-dark-primary shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>Transparency reminder:</strong> Visual scans only describe
            surface appearance and non-guaranteed freshness estimates. Always
            verify smell, texture, and storage history before eating.
          </p>
        </section>
      </div>
    </AppShell>
  );
}
