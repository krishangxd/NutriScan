import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  freshnessEstimationService,
  uncertaintyAssessmentService,
  visualConditionService,
} from '@/src/server/services/food-intelligence.services';
import {
  formatGeminiRouteError,
  NUTRISCAN_AI_MODEL,
} from '@/src/server/services/gemini-client';
import { normalizeCategory, type AssessedUncertaintyLevel } from '@/src/lib/types';

const AnalyzeRequestSchema = z.object({
  imageBase64: z.string().min(64).max(7_000_000),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  confirmedFoodName: z.string().trim().min(1).max(120),
  confirmedCategory: z.string().trim().min(1).max(40),
  classificationConfidence: z.number().min(0).max(100).optional(),
  userContext: z
    .object({
      purchaseDate: z.string().max(32).optional(),
      openingDate: z.string().max(32).optional(),
      storageLocation: z.string().max(80).optional(),
      storageConditions: z.string().max(240).optional(),
    })
    .optional(),
});

function mapUncertaintyEnum(raw: string): AssessedUncertaintyLevel {
  if (raw.startsWith('Low')) return 'Low';
  if (raw.startsWith('High')) return 'High';
  return 'Moderate';
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = AnalyzeRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid food assessment request payload.' },
        { status: 400 }
      );
    }

    const {
      imageBase64,
      mimeType,
      confirmedFoodName,
      confirmedCategory,
      classificationConfidence,
      userContext,
    } = parsed.data;

    const category = normalizeCategory(confirmedCategory);
    const context = {
      purchaseDate: userContext?.purchaseDate || undefined,
      openingDate: userContext?.openingDate || undefined,
      storageLocation: userContext?.storageLocation || undefined,
      storageConditions: userContext?.storageConditions || undefined,
    };

    // Stage 1: Independent Visual Condition Service
    const visualCondition = await visualConditionService.inspectSurface(
      imageBase64,
      mimeType,
      confirmedFoodName
    );

    // Stage 2: Independent Freshness Estimation Service (visual cues + user context)
    const freshness = await freshnessEstimationService.estimateFreshness({
      foodName: confirmedFoodName,
      category,
      visualCondition,
      userContext: context,
    });

    // Stage 3: Independent Deterministic Uncertainty Assessment Service
    const uncertainty = uncertaintyAssessmentService.evaluateUncertainty({
      foodName: confirmedFoodName,
      classificationConfidence: classificationConfidence ?? 75,
      visualCondition,
      userContext: context,
    });

    return NextResponse.json({
      analysis: {
        visibleCondition: visualCondition.visibleConditionSummary,
        abnormalities: visualCondition.abnormalities,
        estimatedFreshness: freshness.estimatedFreshnessWindow,
        freshnessStatusLabel: freshness.freshnessStatusLabel,
        suitabilityStatus: freshness.suitabilityStatus,
        confidenceScore: uncertainty.confidenceScore,
        uncertaintyLevel: mapUncertaintyEnum(uncertainty.uncertaintyLevel),
        uncertaintyNote: uncertainty.uncertaintyNotes,
        canDetermine: uncertainty.modelCapabilities.canDetermine,
        cannotDetermine: uncertainty.modelCapabilities.cannotDetermine,
        storageRecommendation: freshness.storageRecommendation,
        caloriesNote: freshness.caloriesEstimate,
        modelVersion: NUTRISCAN_AI_MODEL,
      },
    });
  } catch (error) {
    console.error('Food condition analysis error:', error);
    const { message, status } = formatGeminiRouteError(
      error,
      'Unable to run condition assessment right now.'
    );
    return NextResponse.json({ error: message }, { status });
  }
}
