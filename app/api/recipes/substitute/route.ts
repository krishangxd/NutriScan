import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { recipeIntelligenceService } from '@/src/server/services/recipe-intelligence.service';
import { formatGeminiRouteError } from '@/src/server/services/gemini-client';

const SubstituteRequestSchema = z.object({
  recipeTitle: z.string().trim().min(1).max(140),
  ingredientName: z.string().trim().min(1).max(140),
  inventory: z
    .array(
      z.object({
        id: z.string().max(128),
        name: z.string().max(120),
        category: z.string().max(40),
        quantityAmount: z.union([z.string(), z.number()]),
        quantityUnit: z.string().max(32),
        latestFreshnessLabel: z.string().max(200),
        latestSuitability: z.string().max(40),
      })
    )
    .max(50),
  nutritionProfile: z
    .object({
      enabled: z.boolean(),
      allergies: z.array(z.string().max(60)).max(25),
      intolerances: z.array(z.string().max(60)).max(25),
      dietaryPreferences: z.array(z.string().max(60)).max(15),
      medicalConditions: z.array(z.string().max(60)).max(20).optional(),
      customRestrictions: z.array(z.string().max(80)).max(20),
      healthcareGuidanceNote: z.string().max(500).optional(),
    })
    .optional(),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = SubstituteRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Please specify a recipe and ingredient to substitute.' },
        { status: 400 }
      );
    }

    const { recipeTitle, ingredientName, inventory, nutritionProfile } =
      parsed.data;

    const result = await recipeIntelligenceService.suggestSubstitutions({
      recipeTitle,
      ingredientName,
      inventory: inventory.map((item) => ({
        id: item.id,
        name: item.name,
        category: item.category,
        quantityAmount: String(item.quantityAmount),
        quantityUnit: item.quantityUnit || 'item',
        latestFreshnessLabel: item.latestFreshnessLabel || 'Suitable for use',
        latestSuitability: item.latestSuitability,
      })),
      profile: nutritionProfile
        ? {
            ...nutritionProfile,
            medicalConditions: nutritionProfile.medicalConditions ?? [],
          }
        : {
            enabled: false,
            allergies: [],
            intolerances: [],
            dietaryPreferences: [],
            medicalConditions: [],
            customRestrictions: [],
            healthcareGuidanceNote: '',
          },
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error('Ingredient substitution error:', error);
    const { message, status } = formatGeminiRouteError(
      error,
      'Unable to suggest substitutions right now.'
    );
    return NextResponse.json({ error: message }, { status });
  }
}
