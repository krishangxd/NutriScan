import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  comprehensiveFoodAssessmentService,
  uncertaintyAssessmentService,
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
  medicalConditions: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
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
      medicalConditions,
      userContext,
    } = parsed.data;

    const category = normalizeCategory(confirmedCategory);
    const context = {
      purchaseDate: userContext?.purchaseDate || undefined,
      openingDate: userContext?.openingDate || undefined,
      storageLocation: userContext?.storageLocation || undefined,
      storageConditions: userContext?.storageConditions || undefined,
    };

    // Single fast unified multimodal call (Visual Condition + Freshness + Nutrients + Medical Guidance)
    const assessed = await comprehensiveFoodAssessmentService.assess({
      imageBase64,
      mimeType,
      foodName: confirmedFoodName,
      category,
      userContext: context,
      medicalConditions,
    });

    // Deterministic Uncertainty Assessment (0ms)
    const uncertainty = uncertaintyAssessmentService.evaluateUncertainty({
      foodName: confirmedFoodName,
      classificationConfidence: classificationConfidence ?? 75,
      visualCondition: assessed.visualCondition,
      userContext: context,
    });

    return NextResponse.json({
      analysis: {
        visibleCondition: assessed.visualCondition.visibleConditionSummary,
        abnormalities: assessed.visualCondition.abnormalities,
        estimatedFreshness: assessed.freshness.estimatedFreshnessWindow,
        freshnessStatusLabel: assessed.freshness.freshnessStatusLabel,
        suitabilityStatus: assessed.freshness.suitabilityStatus,
        confidenceScore: uncertainty.confidenceScore,
        uncertaintyLevel: mapUncertaintyEnum(uncertainty.uncertaintyLevel),
        uncertaintyNote: uncertainty.uncertaintyNotes,
        canDetermine: uncertainty.modelCapabilities.canDetermine,
        cannotDetermine: uncertainty.modelCapabilities.cannotDetermine,
        storageRecommendation: assessed.freshness.storageRecommendation,
        caloriesNote: assessed.freshness.caloriesEstimate,
        nutrients: assessed.nutrients,
        keyNutrients: assessed.keyNutrients,
        medicalGuidance: assessed.medicalGuidance,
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
