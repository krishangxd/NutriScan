'use client';

import React from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  ListOrdered,
  Minus,
  Scale,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
} from 'lucide-react';
import type {
  FssaiComparison,
  FssaiIngredientEstimate,
  FssaiNutrientComparisonItem,
  HealthEvaluation,
  HealthVerdict,
} from '@/src/lib/types';

export function verdictBannerClasses(verdict: HealthVerdict): {
  wrapper: string;
  badge: string;
  label: string;
} {
  if (verdict === 'Healthy') {
    return {
      wrapper: 'bg-success/10 border-success/35',
      badge: 'bg-success text-white',
      label: 'Healthy Food',
    };
  }
  if (verdict === 'Moderately Healthy') {
    return {
      wrapper: 'bg-warning/10 border-warning/35',
      badge: 'bg-warning text-black',
      label: 'Moderately Healthy',
    };
  }
  return {
    wrapper:
      'bg-light-error-container/70 dark:bg-dark-error-container/70 border-light-error/35 dark:border-dark-error/35',
    badge: 'bg-light-error dark:bg-dark-error text-white',
    label: 'Unhealthy Food',
  };
}

function fssaiStatusBadge(item: FssaiNutrientComparisonItem): {
  label: string;
  classes: string;
  icon: 'more' | 'less' | 'within';
} {
  if (item.status === 'more') {
    if (item.assessment === 'beneficial') {
      return {
        label: 'More (Beneficial)',
        classes: 'bg-success/15 text-success border border-success/30',
        icon: 'more',
      };
    }
    return {
      label: 'More than FSSAI std',
      classes:
        'bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container border border-light-error/30 dark:border-dark-error/30',
      icon: 'more',
    };
  }
  if (item.status === 'less') {
    if (item.assessment === 'beneficial') {
      return {
        label: 'Less (Good / Low)',
        classes: 'bg-success/15 text-success border border-success/30',
        icon: 'less',
      };
    }
    if (item.assessment === 'low_concern') {
      return {
        label: 'Less than FSSAI std',
        classes: 'bg-warning/15 text-warning border border-warning/30',
        icon: 'less',
      };
    }
    return {
      label: 'Less than range',
      classes:
        'bg-light-surface-container-high dark:bg-dark-surface-container-high text-light-on-surface-variant dark:text-dark-on-surface-variant border border-light-outline-variant/40 dark:border-dark-outline-variant/40',
      icon: 'less',
    };
  }
  return {
    label: 'Within standard',
    classes:
      'bg-light-secondary-container/70 dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container border border-light-outline-variant/30 dark:border-dark-outline-variant/30',
    icon: 'within',
  };
}

export function HealthVerdictCard({
  evaluation,
  compact = false,
}: {
  evaluation: HealthEvaluation;
  compact?: boolean;
}) {
  const styles = verdictBannerClasses(evaluation.verdict);
  const negatives = evaluation.negativeFactors || [];
  const positives = evaluation.positiveFactors || [];

  return (
    <section
      className={`rounded-3xl border ${styles.wrapper} ${
        compact ? 'p-4 space-y-3' : 'p-5 space-y-4'
      } print-avoid-break`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {evaluation.verdict === 'Healthy' ? (
            <ShieldCheck className="w-5 h-5 text-success shrink-0" />
          ) : evaluation.verdict === 'Unhealthy' ? (
            <AlertTriangle className="w-5 h-5 text-light-error dark:text-dark-error shrink-0" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-warning shrink-0" />
          )}
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Nutrition Health Verdict
            </p>
            <h3 className="font-headline font-bold text-base sm:text-lg leading-tight">
              {styles.label}
            </h3>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`px-3 py-1 rounded-xl text-xs font-bold ${styles.badge}`}
          >
            {evaluation.verdict}
          </span>
          <span className="px-2.5 py-1 rounded-xl bg-light-surface-container-lowest/85 dark:bg-dark-surface-container/85 font-mono text-xs font-bold">
            {evaluation.score}/100
          </span>
        </div>
      </div>

      {evaluation.summary ? (
        <p className="text-xs sm:text-sm leading-relaxed text-light-on-surface dark:text-dark-on-surface">
          {evaluation.summary}
        </p>
      ) : null}

      {negatives.length > 0 || positives.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          {negatives.length > 0 ? (
            <div className="p-3 rounded-2xl bg-light-surface-container-lowest/85 dark:bg-dark-surface-container/80 border border-light-outline-variant/40 dark:border-dark-outline-variant/40 space-y-2">
              <p className="font-semibold text-light-error dark:text-dark-error flex items-center gap-1.5">
                <ThumbsDown className="w-3.5 h-3.5 shrink-0" />
                <span>Negative Nutrition Factors</span>
              </p>
              <ul className="space-y-1.5">
                {negatives.map((f, i) => (
                  <li key={`${f.factor}-${i}`} className="leading-relaxed">
                    <span className="font-semibold">{f.factor}:</span>{' '}
                    <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {f.detail}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {positives.length > 0 ? (
            <div className="p-3 rounded-2xl bg-light-surface-container-lowest/85 dark:bg-dark-surface-container/80 border border-light-outline-variant/40 dark:border-dark-outline-variant/40 space-y-2">
              <p className="font-semibold text-success flex items-center gap-1.5">
                <ThumbsUp className="w-3.5 h-3.5 shrink-0" />
                <span>Positive Nutrition Factors</span>
              </p>
              <ul className="space-y-1.5">
                {positives.map((f, i) => (
                  <li key={`${f.factor}-${i}`} className="leading-relaxed">
                    <span className="font-semibold">{f.factor}:</span>{' '}
                    <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {f.detail}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export function FssaiComparisonCard({
  comparison,
  compact = false,
}: {
  comparison: FssaiComparison;
  compact?: boolean;
}) {
  if (!comparison || !comparison.items || comparison.items.length === 0) {
    return null;
  }

  return (
    <section
      className={`rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 ${
        compact ? 'p-4 space-y-3' : 'p-5 space-y-4'
      } print-avoid-break`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Scale className="w-4 h-4 text-light-primary dark:text-dark-primary shrink-0" />
          <div>
            <h3 className="font-headline font-semibold text-base leading-tight">
              FSSAI Nutrient Standards ({comparison.basisLabel})
            </h3>
            <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Highlights nutrients that are more or less than FSSAI / ICMR-NIN{' '}
              {comparison.basisLabel} benchmarks
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
          {comparison.concernExcessCount > 0 ? (
            <span className="px-2 py-0.5 rounded-md bg-light-error-container dark:bg-dark-error-container text-light-on-error-container dark:text-dark-on-error-container font-semibold">
              {comparison.concernExcessCount} high vs std
            </span>
          ) : null}
          {comparison.moreCount > 0 ? (
            <span className="px-2 py-0.5 rounded-md bg-light-surface-container dark:bg-dark-surface-container font-medium">
              {comparison.moreCount} more
            </span>
          ) : null}
          {comparison.lessCount > 0 ? (
            <span className="px-2 py-0.5 rounded-md bg-light-surface-container dark:bg-dark-surface-container font-medium">
              {comparison.lessCount} less
            </span>
          ) : null}
        </div>
      </div>

      <div className="divide-y divide-light-outline-variant/35 dark:divide-dark-outline-variant/35">
        {comparison.items.map((item) => {
          const badge = fssaiStatusBadge(item);
          return (
            <div
              key={item.nutrient}
              className="py-2.5 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="text-xs sm:text-sm font-semibold shrink-0">
                    {item.label}
                  </span>
                  <span className="text-[11px] font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    Std: {item.standardLabel}
                  </span>
                </div>
                <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
                  {item.deltaText}
                </p>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                <span className="font-mono font-bold text-xs sm:text-sm tabular-nums">
                  {item.actual}
                  {item.unit}
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold ${badge.classes}`}
                >
                  {badge.icon === 'more' ? (
                    <ArrowUpRight className="w-3 h-3 shrink-0" />
                  ) : badge.icon === 'less' ? (
                    <ArrowDownRight className="w-3 h-3 shrink-0" />
                  ) : item.assessment === 'optimal' ? (
                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                  ) : (
                    <Minus className="w-3 h-3 shrink-0" />
                  )}
                  <span>{badge.label}</span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function FssaiIngredientsCard({
  ingredients,
  basisLabel = 'per 100g',
  compact = false,
}: {
  ingredients: FssaiIngredientEstimate[];
  basisLabel?: string;
  compact?: boolean;
}) {
  if (!ingredients || ingredients.length === 0) return null;

  return (
    <section
      className={`rounded-3xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/50 dark:border-dark-outline-variant/50 ${
        compact ? 'p-4 space-y-3' : 'p-5 space-y-4'
      } print-avoid-break`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ListOrdered className="w-4 h-4 text-light-primary dark:text-dark-primary shrink-0" />
          <div>
            <h3 className="font-headline font-semibold text-base leading-tight">
              Average Ingredient Amounts (FSSAI QUID Standard)
            </h3>
            <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Descending-weight average composition ({basisLabel})
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-2.5">
        {ingredients.map((ing, idx) => {
          const pct = Math.max(0, Math.min(100, Number(ing.avgPercent) || 0));
          const grams = Number(ing.avgGramsPer100g ?? pct) || pct;
          return (
            <div key={`${ing.name}-${idx}`} className="space-y-1">
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <div className="flex items-baseline gap-2 min-w-0">
                  <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {idx + 1}.
                  </span>
                  <span className="font-semibold truncate">{ing.name}</span>
                  {ing.sourceNote || ing.role ? (
                    <span className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate hidden sm:inline">
                      · {ing.sourceNote || ing.role}
                    </span>
                  ) : null}
                </div>
                <span className="font-mono font-semibold tabular-nums shrink-0">
                  ~{pct.toFixed(1)}% ({grams.toFixed(1)}g)
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high overflow-hidden">
                <div
                  className="h-full rounded-full bg-light-primary dark:bg-dark-primary transition-all"
                  style={{ width: `${Math.max(3, pct)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
