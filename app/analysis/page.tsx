'use client';

import React, { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  HeartPulse,
  HelpCircle,
  History,
  Loader2,
  Package,
  Printer,
  ScanLine,
  Search,
  ShieldAlert,
  ThermometerSnowflake,
  XCircle,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { FoodImage } from '@/components/FoodImage';
import {
  FssaiComparisonCard,
  FssaiIngredientsCard,
  HealthVerdictCard,
} from '@/components/HealthFssaiSections';
import { useNutriScan } from '@/components/NutriScanProvider';
import { postAiJson } from '@/src/lib/api-client';
import { normalizeThresholds } from '@/src/lib/nutrition-thresholds';
import {
  getFoodItemById,
  getScanAssessmentById,
  listScansForFoodItem,
} from '@/src/lib/firestore-repository';
import {
  MEDICAL_CONDITION_PRESETS,
  formatCategoryLabel,
  formatRelativeDate,
  formatSuitabilityLabel,
  parseFssaiComparisons,
  parseFssaiIngredients,
  parseMedicalGuidance,
  parseNutritionFactors,
  type HealthEvaluation,
  type MedicalConditionGuidance,
  type NutriFoodItem,
  type NutriScanAssessment,
} from '@/src/lib/types';

function verdictBadgeClasses(verdict: MedicalConditionGuidance['verdict']): string {
  if (verdict === 'Generally avoid') {
    return 'bg-light-error-container/80 dark:bg-dark-error-container/80 text-light-on-error-container dark:text-dark-on-error-container';
  }
  if (verdict === 'Eat with caution') {
    return 'bg-warning/15 text-warning';
  }
  return 'bg-success/15 text-success';
}

function AnalysisContent() {
  const searchParams = useSearchParams();
  const requestedItemId = searchParams.get('itemId');
  const requestedScanId = searchParams.get('scanId');

  const { firebaseUser, foodItems, nutritionProfile } = useNutriScan();
  const activeThresholds = useMemo(
    () => normalizeThresholds(nutritionProfile),
    [nutritionProfile]
  );

  const [item, setItem] = useState<NutriFoodItem | null>(null);
  const [scan, setScan] = useState<NutriScanAssessment | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [copiedStorage, setCopiedStorage] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);

  // On-demand medical condition checker
  const [conditionQuery, setConditionQuery] = useState('');
  const [checkingCondition, setCheckingCondition] = useState(false);
  const [conditionError, setConditionError] = useState<string | null>(null);
  const [extraGuidance, setExtraGuidance] = useState<MedicalConditionGuidance[]>(
    []
  );

  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!firebaseUser) return;
      setLoading(true);
      setError(null);
      setExtraGuidance([]);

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

  const combinedMedicalGuidance = useMemo(() => {
    const saved = scan ? parseMedicalGuidance(scan.medicalGuidance || []) : [];
    const seen = new Set(saved.map((g) => g.condition.toLowerCase()));
    const merged = [...saved];
    for (const entry of extraGuidance) {
      if (!seen.has(entry.condition.toLowerCase())) {
        seen.add(entry.condition.toLowerCase());
        merged.unshift(entry);
      }
    }
    return merged;
  }, [scan, extraGuidance]);

  const savedHealthEvaluation = useMemo<HealthEvaluation | null>(() => {
    if (!scan?.healthVerdict) return null;
    const factors = parseNutritionFactors(scan.nutritionFactors || []);
    return {
      verdict: scan.healthVerdict,
      score: scan.healthScore ?? 70,
      summary: scan.healthSummary || '',
      positiveFactors: factors.filter((f) => f.polarity === '+'),
      negativeFactors: factors.filter((f) => f.polarity === '-'),
    };
  }, [scan]);

  const savedFssaiComparison = useMemo(
    () =>
      scan?.fssaiComparisons
        ? parseFssaiComparisons(
            scan.fssaiComparisons,
            scan.fssaiBasisLabel || 'per 100g'
          )
        : null,
    [scan]
  );

  const savedFssaiIngredients = useMemo(
    () =>
      scan?.fssaiIngredients ? parseFssaiIngredients(scan.fssaiIngredients) : [],
    [scan]
  );

  const handleCopyStorage = async () => {
    if (!scan) return;
    try {
      await navigator.clipboard.writeText(scan.storageRecommendation);
      setCopiedStorage(true);
      setTimeout(() => setCopiedStorage(false), 2000);
    } catch {
      // Clipboard may be restricted
    }
  };

  const handleCopySummary = async () => {
    if (!scan) return;
    const healthText = savedHealthEvaluation
      ? `Health Verdict: ${savedHealthEvaluation.verdict} (${savedHealthEvaluation.score}/100) — ${savedHealthEvaluation.summary}`
      : '';
    const fssaiText = savedFssaiComparison
      ? `FSSAI Nutrient Standards (${savedFssaiComparison.basisLabel}):\n${savedFssaiComparison.items
          .map(
            (it) =>
              `- ${it.label}: ${it.actual}${it.unit} (${it.deltaText})`
          )
          .join('\n')}`
      : '';
    const ingredientsText =
      savedFssaiIngredients.length > 0
        ? `Estimated Ingredients (FSSAI avg):\n${savedFssaiIngredients
            .map(
              (ing, idx) =>
                `${idx + 1}. ${ing.name}: ~${ing.avgPercent.toFixed(1)}% (${ing.avgGramsPer100g.toFixed(1)}g)`
            )
            .join('\n')}`
        : '';
    const nutrientsText =
      scan.keyNutrients.length > 0
        ? `Approximate Nutrients:\n- ${scan.keyNutrients.join('\n- ')}`
        : scan.caloriesNote
          ? `Energy: ${scan.caloriesNote}`
          : '';
    const medicalText =
      combinedMedicalGuidance.length > 0
        ? `Medical Condition Suitability:\n${combinedMedicalGuidance
            .map((m) => `- ${m.condition}: ${m.verdict} — ${m.reason}`)
            .join('\n')}`
        : '';

    const fullText = [
      `NutriScan Report: ${scan.detectedName}`,
      healthText,
      `Freshness Estimate: ${scan.estimatedFreshness} (${scan.confidenceScore}% confidence)`,
      `Visible Condition: ${scan.visibleCondition}`,
      fssaiText,
      ingredientsText,
      nutrientsText,
      medicalText,
      `Storage Tip: ${scan.storageRecommendation}`,
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      await navigator.clipboard.writeText(fullText);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2000);
    } catch {
      // Clipboard may be restricted
    }
  };

  const handleCheckMedicalCondition = async (conditionName: string) => {
    const clean = conditionName.trim();
    if (!scan || !clean) {
      setConditionError('Enter a medical condition to check.');
      return;
    }

    setCheckingCondition(true);
    setConditionError(null);
    try {
      const res = await postAiJson<{ guidance: MedicalConditionGuidance }>(
        '/api/assessments/medical-check',
        {
          foodName: scan.detectedName,
          foodCategory: scan.detectedCategory,
          condition: clean,
          keyNutrients: scan.keyNutrients,
          ...(nutritionProfile?.age !== undefined
            ? { userAge: nutritionProfile.age }
            : {}),
        }
      );
      setExtraGuidance((prev) => [
        res.guidance,
        ...prev.filter(
          (g) => g.condition.toLowerCase() !== res.guidance.condition.toLowerCase()
        ),
      ]);
      setConditionQuery('');
    } catch (err) {
      setConditionError(
        err instanceof Error
          ? err.message
          : 'Could not evaluate this medical condition right now.'
      );
    } finally {
      setCheckingCondition(false);
    }
  };

  if (loading) {
    return (
      <AppShell>
        <div className="max-w-4xl mx-auto space-y-5 py-6">
          <div className="h-10 w-64 rounded-xl bg-light-surface-container dark:bg-dark-surface-container skeleton-block" />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 h-72 rounded-3xl bg-light-surface-container dark:bg-dark-surface-container skeleton-block" />
            <div className="lg:col-span-7 space-y-4">
              <div className="h-24 rounded-2xl bg-light-surface-container dark:bg-dark-surface-container skeleton-block" />
              <div className="h-44 rounded-3xl bg-light-surface-container dark:bg-dark-surface-container skeleton-block" />
              <div className="h-44 rounded-3xl bg-light-surface-container dark:bg-dark-surface-container skeleton-block" />
            </div>
          </div>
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
              'Scan a food item first to inspect its visible condition, approximate nutrients, and medical condition suitability.'}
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

  const scannedDateFormatted = new Date(scan.createdAt).toLocaleDateString(
    undefined,
    { year: 'numeric', month: 'short', day: 'numeric' }
  );

  return (
    <AppShell>
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href={`/my-food/${item.id}`}
              className="w-10 h-10 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 flex items-center justify-center hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition shrink-0 no-print"
              aria-label="Open food details"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-light-secondary dark:text-dark-secondary">
                Food Report · Scanned {scannedDateFormatted} ({formatRelativeDate(scan.createdAt)})
              </p>
              <h1 className="font-headline text-2xl sm:text-3xl font-bold truncate">
                {scan.detectedName}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print">
            <button
              type="button"
              onClick={() => void handleCopySummary()}
              className="min-h-[40px] px-3 py-2 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
            >
              {copiedSummary ? (
                <>
                  <Check className="w-3.5 h-3.5 text-success" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Report</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[40px] px-3 py-2 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
            <Link
              href={`/scanner?rescanItemId=${encodeURIComponent(item.id)}`}
              className="min-h-[40px] px-3 py-2 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-95 transition"
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span>Rescan</span>
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Column: Photo, Nutrients Summary & Saved Record */}
          <div className="lg:col-span-5 space-y-4 min-w-0">
            <div className="rounded-3xl overflow-hidden border border-light-outline-variant/45 dark:border-dark-outline-variant/45 bg-light-surface-container-lowest dark:bg-dark-surface-container-low print-avoid-break">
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

            {/* Approximate Nutrients Breakdown */}
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 space-y-3 print-avoid-break">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                  <h2 className="font-headline font-semibold text-base">
                    Approximate Nutrients
                  </h2>
                </div>
                <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Per serving est.
                </span>
              </div>

              {scan.keyNutrients && scan.keyNutrients.length > 0 ? (
                <dl className="divide-y divide-light-outline-variant/30 dark:divide-dark-outline-variant/30 text-xs">
                  {scan.keyNutrients.map((line, index) => {
                    const sepIdx = line.indexOf(':');
                    const label =
                      sepIdx > 0 ? line.slice(0, sepIdx).trim() : null;
                    const value =
                      sepIdx > 0 ? line.slice(sepIdx + 1).trim() : line;
                    const lowerLabel = label?.toLowerCase() ?? '';
                    const isThresholdRow = lowerLabel.startsWith('threshold');
                    const isItemRow = lowerLabel.startsWith('item (');
                    return (
                      <div
                        key={`${line}-${index}`}
                        className={`py-2 flex items-baseline justify-between gap-3 ${
                          isThresholdRow
                            ? 'text-warning font-semibold'
                            : isItemRow
                              ? 'bg-light-surface-container-low/60 dark:bg-dark-surface-container/60 px-2 rounded-lg my-0.5'
                              : ''
                        }`}
                      >
                        <dt
                          className={
                            isThresholdRow
                              ? 'text-warning'
                              : isItemRow
                                ? 'text-light-primary dark:text-dark-primary font-semibold'
                                : 'text-light-on-surface-variant dark:text-dark-on-surface-variant'
                          }
                        >
                          {label || 'Nutrient'}
                        </dt>
                        <dd className="font-mono font-semibold text-right tabular-nums text-xs">
                          {value}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              ) : (
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                  {scan.caloriesNote ||
                    'Rescan this food to generate a detailed approximate nutrient profile.'}
                </p>
              )}

              <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant pt-1">
                Values are visual approximations based on standard portion sizes
                and are not laboratory measurements.
              </p>
            </section>

            {/* Saved Record Summary */}
            <div className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 space-y-3 print-avoid-break">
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

              <div className="flex flex-wrap gap-2 no-print">
                <Link
                  href={`/my-food/${item.id}`}
                  className="flex-1 min-h-[40px] px-3.5 py-2 rounded-xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>History & Edit</span>
                </Link>
                <Link
                  href="/kitchen"
                  className="flex-1 min-h-[40px] px-3.5 py-2 rounded-xl bg-light-surface-container dark:bg-dark-surface-container text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high transition"
                >
                  <Package className="w-3.5 h-3.5" />
                  <span>Smart Kitchen</span>
                </Link>
              </div>
            </div>
          </div>

          {/* Right Column: Health Verdict, FSSAI Per-100g, Suitability & Medical Guidance */}
          <div className="lg:col-span-7 space-y-4 min-w-0">
            {savedHealthEvaluation ? (
              <HealthVerdictCard evaluation={savedHealthEvaluation} />
            ) : null}

            {savedFssaiComparison ? (
              <FssaiComparisonCard comparison={savedFssaiComparison} />
            ) : null}

            {savedFssaiIngredients.length > 0 ? (
              <FssaiIngredientsCard
                ingredients={savedFssaiIngredients}
                basisLabel={scan.fssaiBasisLabel || 'per 100g'}
              />
            ) : null}

            <div className={`p-4 rounded-2xl border ${suitabilityBanner.bg} print-avoid-break`}>
              <p className="font-semibold text-sm">{suitabilityBanner.label}</p>
              <p className="text-xs mt-1 opacity-90 leading-relaxed">
                {suitabilityBanner.detail}
              </p>
            </div>

            {/* Medical Condition Suitability Section */}
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 space-y-4 print-avoid-break">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <HeartPulse className="w-4 h-4 text-light-primary dark:text-dark-primary" />
                  <h2 className="font-headline font-semibold text-base">
                    Medical Condition Suitability
                  </h2>
                  {nutritionProfile?.age !== undefined ? (
                    <span className="px-2 py-0.5 rounded-md bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container text-[11px] font-semibold">
                      Age {nutritionProfile.age}
                    </span>
                  ) : null}
                </div>
                <Link
                  href="/nutrition"
                  className="text-xs font-medium text-light-primary dark:text-dark-primary hover:underline no-print"
                >
                  Edit saved conditions
                </Link>
              </div>

              {combinedMedicalGuidance.length > 0 ? (
                <div className="divide-y divide-light-outline-variant/35 dark:divide-dark-outline-variant/35">
                  {combinedMedicalGuidance.map((entry) => (
                    <div
                      key={entry.condition}
                      className="py-3 first:pt-0 last:pb-0 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-sm">
                          {entry.condition}
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-md text-xs font-semibold ${verdictBadgeClasses(
                            entry.verdict
                          )}`}
                        >
                          {entry.verdict}
                        </span>
                      </div>
                      <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
                        {entry.reason}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Check any medical condition below to see whether someone with
                  that condition should generally eat or limit{' '}
                  <strong>{scan.detectedName}</strong>.
                </p>
              )}

              {/* Instant On-Demand Medical Condition Check */}
              <div className="pt-3 border-t border-light-outline-variant/35 dark:border-dark-outline-variant/35 space-y-2.5 no-print">
                <p className="text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Check another medical condition for {scan.detectedName}
                </p>

                <div className="flex flex-wrap gap-1.5">
                  {MEDICAL_CONDITION_PRESETS.slice(0, 6).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={checkingCondition}
                      onClick={() => void handleCheckMedicalCondition(preset)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-light-surface-container dark:bg-dark-surface-container hover:bg-light-secondary-container dark:hover:bg-dark-secondary-container transition cursor-pointer disabled:opacity-50"
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleCheckMedicalCondition(conditionQuery);
                  }}
                  className="flex gap-2"
                >
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 text-light-on-surface-variant dark:text-dark-on-surface-variant absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={conditionQuery}
                      onChange={(e) => setConditionQuery(e.target.value)}
                      placeholder="Type any condition (e.g. Diabetes, GERD, Kidney stones)..."
                      aria-label="Medical condition to check"
                      className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant/60 dark:border-dark-outline-variant/60 text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={checkingCondition || !conditionQuery.trim()}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-light-primary dark:bg-dark-primary text-light-on-primary dark:text-dark-on-primary text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-95 transition cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {checkingCondition ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : null}
                    <span>Check</span>
                  </button>
                </form>

                {conditionError ? (
                  <p
                    role="alert"
                    className="text-xs text-light-error dark:text-dark-error"
                  >
                    {conditionError}
                  </p>
                ) : null}

                <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Informational guidance only — not medical diagnosis or
                  prescription. Always consult your clinician or dietitian.
                </p>
              </div>
            </section>

            {/* 1. Visible Condition */}
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 space-y-3 print-avoid-break">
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
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 space-y-3 print-avoid-break">
              <div className="flex flex-wrap items-center justify-between gap-2">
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
                    Confidence ({scan.uncertaintyLevel} uncertainty · min{' '}
                    {activeThresholds.minConfidenceThreshold}%)
                  </span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      scan.confidenceScore <
                      activeThresholds.minConfidenceThreshold
                        ? 'text-warning'
                        : ''
                    }`}
                  >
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
            <section className="rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/45 dark:border-dark-outline-variant/45 p-5 space-y-2.5 print-avoid-break">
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
                  className="text-xs font-medium text-light-primary dark:text-dark-primary inline-flex items-center gap-1 hover:underline cursor-pointer no-print"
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
            <section className="rounded-3xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 p-5 space-y-4 print-avoid-break">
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
