import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { comprehensiveFoodAssessmentService } from '@/src/server/services/food-intelligence.services';
import { formatGeminiRouteError } from '@/src/server/services/gemini-client';

const MedicalCheckSchema = z.object({
  foodName: z.string().trim().min(1).max(120),
  category: z.string().trim().min(1).max(40).default('other'),
  condition: z.string().trim().min(2).max(80),
  keyNutrients: z.array(z.string().max(120)).max(16).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = MedicalCheckSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Please enter a valid medical condition to check.' },
        { status: 400 }
      );
    }

    const guidance =
      await comprehensiveFoodAssessmentService.checkFoodForCondition(
        parsed.data
      );

    return NextResponse.json({ guidance });
  } catch (error) {
    console.error('Medical condition check error:', error);
    const { message, status } = formatGeminiRouteError(
      error,
      'Unable to check this medical condition right now.'
    );
    return NextResponse.json({ error: message }, { status });
  }
}
