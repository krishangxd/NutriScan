import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { recipeIntelligenceService } from '@/src/server/services/recipe-intelligence.service';
import { formatGeminiRouteError } from '@/src/server/services/gemini-client';
import type { CompatibilityStatus } from '@/src/lib/types';

const InventoryItemSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(120),
  category: z.string().min(1).max(40),
  quantityAmount: z.union([z.string(), z.number()]),
  quantityUnit: z.string().max(32),
  latestFreshnessLabel: z.string().max(200),
  latestSuitability: z.string().max(40),
});

const RecommendRequestSchema = z.object({
  inventory: z.array(InventoryItemSchema).max(50),
  healthPriority: z.number().min(0).max(100),
  tastePriority: z.number().min(0).max(100),
  cookWithWhatIHave: z.boolean().default(false),
  count: z.number().int().min(1).max(3).optional(),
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
    const parsed = RecommendRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid recipe recommendation request.' },
        { status: 400 }
      );
    }

    const {
      inventory,
      healthPriority,
      tastePriority,
      cookWithWhatIHave,
      count,
      nutritionProfile,
    } = parsed.data;

    // Strictly pass only items independently assessed as suitable_for_use
    const suitableInventory = inventory
      .filter((item) => item.latestSuitability === 'suitable_for_use')
      .map((item) => ({
        id: item.id,
        name: item.name,
        category: item.category,
        quantityAmount: String(item.quantityAmount),
        quantityUnit: item.quantityUnit || 'item',
        latestFreshnessLabel: item.latestFreshnessLabel || 'Suitable for use',
        latestSuitability: item.latestSuitability,
      }));

    const profile = nutritionProfile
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
        };

    const candidates = await recipeIntelligenceService.recommendRecipes({
      inventory: suitableInventory,
      healthPriority: Math.round(healthPriority),
      tastePriority: Math.round(tastePriority),
      cookWithWhatIHave,
      profile,
      count: count ?? 3,
    });

    // Map cleanly into our Firestore SavedRecipe blueprint structure
    const recipes = candidates.map((c) => {
      const availableIngredients = c.ingredients
        .filter((i) => i.availableInInventory)
        .map((i) => `${i.quantity} ${i.name}`.trim())
        .slice(0, 20);
      const missingIngredients = c.ingredients
        .filter((i) => !i.availableInInventory)
        .map((i) => `${i.quantity} ${i.name}`.trim())
        .slice(0, 20);
      const usedInventoryIds = Array.from(
        new Set(
          c.ingredients
            .map((i) => i.inventoryItemId)
            .filter((id): id is string => Boolean(id))
        )
      ).slice(0, 20);

      const allergyWarnings = c.compatibilityWarnings
        .map((w) => `${w.label}: ${w.detail}`)
        .slice(0, 10);

      const hasBlock = c.compatibilityWarnings.some(
        (w) => w.severity === 'block'
      );
      const hasWarning = c.compatibilityWarnings.some(
        (w) => w.severity === 'warning'
      );
      const compatibilityStatus: CompatibilityStatus = hasBlock
        ? 'blocked'
        : hasWarning
          ? 'caution'
          : 'compatible';

      const explanationParts = [
        c.wasteAwareNote,
        ...(c.nutrition.highlights || []),
        c.nutrition.uncertaintyNote,
      ].filter(Boolean);

      return {
        title: c.title,
        prepMinutes: c.prepMinutes,
        servings: c.servings,
        healthPriorityInput: Math.round(healthPriority),
        tastePriorityInput: Math.round(tastePriority),
        healthMatchScore: c.healthMatchScore,
        tasteMatchScore: c.tasteMatchScore,
        calories: c.nutrition.calories,
        proteinGrams: c.nutrition.proteinGrams,
        carbsGrams: c.nutrition.carbsGrams,
        fatGrams: c.nutrition.fatGrams,
        nutritionExplanation: explanationParts.join(' · ').slice(0, 400),
        availableIngredients,
        missingIngredients,
        usedInventoryIds,
        steps: c.instructions.slice(0, 20),
        allergyWarnings,
        compatibilityStatus,
      };
    });

    return NextResponse.json({
      recipes,
      suitableCountUsed: suitableInventory.length,
    });
  } catch (error) {
    console.error('Recipe recommendation error:', error);
    const { message, status } = formatGeminiRouteError(
      error,
      'Unable to generate Smart Kitchen recipes right now.'
    );
    return NextResponse.json({ error: message }, { status });
  }
}
