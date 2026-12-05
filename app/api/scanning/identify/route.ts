import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { foodClassificationService } from '@/src/server/services/food-intelligence.services';
import { formatGeminiRouteError } from '@/src/server/services/gemini-client';
import { normalizeCategory } from '@/src/lib/types';

const IdentifyRequestSchema = z.object({
  imageBase64: z.string().min(64).max(7_000_000),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = IdentifyRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Please provide a valid JPEG, PNG, or WebP food image.' },
        { status: 400 }
      );
    }

    const result = await foodClassificationService.classify(
      parsed.data.imageBase64,
      parsed.data.mimeType
    );

    const parsedQty = Number(result.suggestedQuantityAmount);

    return NextResponse.json({
      classification: {
        isFoodDetected: result.isFoodDetected,
        detectedName: result.detectedName,
        detectedCategory: normalizeCategory(result.detectedCategory),
        alternativeCandidates: result.alternativeCandidates,
        classificationConfidence: result.classificationConfidence,
        suggestedStorageLocation: result.suggestedStorageLocation,
        suggestedQuantityAmount:
          Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1,
        suggestedQuantityUnit: result.suggestedQuantityUnit || 'item',
        clarifyingQuestions: result.clarifyingQuestions,
      },
    });
  } catch (error) {
    console.error('Food identification error:', error);
    const { message, status } = formatGeminiRouteError(
      error,
      'Unable to identify the food photograph right now.'
    );
    return NextResponse.json({ error: message }, { status });
  }
}
