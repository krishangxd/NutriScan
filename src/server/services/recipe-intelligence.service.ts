import { Type, ThinkingLevel } from '@google/genai';
import { generateContentWithRetry, NUTRISCAN_AI_MODEL } from './gemini-client';
import {
  dietaryCompatibilityService,
  type NutritionProfileInput,
} from './dietary-compatibility.service';
import type {
  CompatibilityWarning,
  RecipeIngredientItem,
  RecipeNutritionInfo,
} from '../../lib/types';

export interface InventoryCandidateItem {
  id: string;
  name: string;
  category: string;
  quantityAmount: string;
  quantityUnit: string;
  latestFreshnessLabel: string;
  latestSuitability: string;
}

export interface GeneratedRecipeCandidate {
  title: string;
  prepMinutes: number;
  servings: number;
  healthMatchScore: number;
  tasteMatchScore: number;
  wasteAwareNote: string;
  ingredients: RecipeIngredientItem[];
  instructions: string[];
  nutrition: RecipeNutritionInfo;
  compatibilityWarnings: CompatibilityWarning[];
}

export interface IRecipeIntelligenceService {
  recommendRecipes(input: {
    inventory: InventoryCandidateItem[];
    healthPriority: number;
    tastePriority: number;
    cookWithWhatIHave: boolean;
    profile: NutritionProfileInput;
    count?: number;
  }): Promise<GeneratedRecipeCandidate[]>;

  suggestSubstitutions(input: {
    recipeTitle: string;
    ingredientName: string;
    inventory: InventoryCandidateItem[];
    profile: NutritionProfileInput;
  }): Promise<{
    ingredient: string;
    substitutions: Array<{
      substitute: string;
      ratio: string;
      inInventory: boolean;
      nutritionNote: string;
    }>;
  }>;
}

export interface INutritionalAnalysisService {
  analyzeRecipeNutrition(input: {
    title: string;
    servings: number;
    ingredients: RecipeIngredientItem[];
  }): Promise<RecipeNutritionInfo>;
}

// Service 5: Independent Recipe Intelligence Service (structured + validated)
export class GeminiRecipeIntelligenceService
  implements IRecipeIntelligenceService
{
  async recommendRecipes(input: {
    inventory: InventoryCandidateItem[];
    healthPriority: number;
    tastePriority: number;
    cookWithWhatIHave: boolean;
    profile: NutritionProfileInput;
    count?: number;
  }): Promise<GeneratedRecipeCandidate[]> {
    // CRITICAL WASTE-AWARE SAFETY FILTER:
    // Only use items independently assessed as suitable_for_use.
    // Never recommend food flagged as do_not_recommend or inspect_carefully.
    const suitableItems = input.inventory.filter(
      (item) => item.latestSuitability === 'suitable_for_use'
    );

    const priorityAttentionItems = suitableItems.filter(
      (item) =>
        item.latestFreshnessLabel === 'Use soon' ||
        item.latestFreshnessLabel === 'Peak'
    );

    const targetCount = Math.min(3, Math.max(1, input.count ?? 3));

    const inventoryText =
      suitableItems.length > 0
        ? suitableItems
            .map(
              (i) =>
                `- [id:${i.id}] ${i.name} (${i.quantityAmount} ${i.quantityUnit}, condition: ${i.latestFreshnessLabel}, suitability: suitable_for_use)`
            )
            .join('\n')
        : 'User inventory is currently empty. Suggest balanced, accessible home recipes using common staples and mark ingredients as not in inventory.';

    const attentionText =
      priorityAttentionItems.length > 0
        ? `Prioritize these independently suitable items that need attention soon: ${priorityAttentionItems.map((i) => i.name).join(', ')}.`
        : 'Use the user inventory sensibly to minimize waste.';

    const dietaryText = input.profile.enabled
      ? [
          input.profile.medicalConditions && input.profile.medicalConditions.length > 0
            ? `STRICT MEDICAL CONDITIONS TO HONOR (ONLY suggest recipes safe & tailored for these): ${input.profile.medicalConditions.join(', ')}.`
            : '',
          input.profile.allergies.length > 0
            ? `STRICTLY EXCLUDE ALLERGENS: ${input.profile.allergies.join(', ')}.`
            : '',
          input.profile.intolerances.length > 0
            ? `STRICTLY EXCLUDE INTOLERANCES: ${input.profile.intolerances.join(', ')}.`
            : '',
          input.profile.dietaryPreferences.length > 0
            ? `STRICT DIETARY PREFERENCES (ONLY suggest matching recipes): ${input.profile.dietaryPreferences.join(', ')}.`
            : '',
          input.profile.customRestrictions.length > 0
            ? `STRICT RESTRICTIONS: ${input.profile.customRestrictions.join(', ')}.`
            : '',
          input.profile.healthcareGuidanceNote
            ? `User-entered healthcare guidance note (honor strictly without diagnosing): ${input.profile.healthcareGuidanceNote}`
            : '',
        ]
          .filter(Boolean)
          .join('\n')
      : 'No dietary profile restrictions active.';

    const prompt = `Generate ${targetCount} structured, practical home recipes tailored to:
- Health Priority: ${input.healthPriority}/100
- Taste Priority: ${input.tastePriority}/100
${input.cookWithWhatIHave ? 'COOK WITH WHAT I HAVE MODE: Rely almost exclusively on the suitable inventory items below plus basic salt/pepper/oil/water.' : 'You may include 1-3 complementary pantry ingredients if needed, clearly marking them availableInInventory: false.'}

Suitable Inventory Items:
${inventoryText}

${attentionText}

${dietaryText}

RULES:
- ONLY generate recipes 100% compliant with the user's medical conditions, allergies, intolerances, and dietary preferences.
- Keep instructions concise (4-6 clear steps) and realistic per-serving nutrition estimates (including sodiumMg).`;

    const response = await generateContentWithRetry({
      model: NUTRISCAN_AI_MODEL,
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              prepMinutes: { type: Type.INTEGER },
              servings: { type: Type.INTEGER },
              healthMatchScore: { type: Type.INTEGER },
              tasteMatchScore: { type: Type.INTEGER },
              wasteAwareNote: { type: Type.STRING },
              ingredients: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    quantity: { type: Type.STRING },
                    availableInInventory: { type: Type.BOOLEAN },
                    inventoryItemId: { type: Type.STRING },
                  },
                  required: ['name', 'quantity', 'availableInInventory'],
                },
              },
              instructions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              nutrition: {
                type: Type.OBJECT,
                properties: {
                  calories: { type: Type.INTEGER },
                  proteinGrams: { type: Type.INTEGER },
                  carbsGrams: { type: Type.INTEGER },
                  fatGrams: { type: Type.INTEGER },
                  fiberGrams: { type: Type.INTEGER },
                  sodiumMg: { type: Type.INTEGER },
                  highlights: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  uncertaintyNote: { type: Type.STRING },
                },
                required: [
                  'calories',
                  'proteinGrams',
                  'carbsGrams',
                  'fatGrams',
                  'fiberGrams',
                  'highlights',
                  'uncertaintyNote',
                ],
              },
            },
            required: [
              'title',
              'prepMinutes',
              'servings',
              'healthMatchScore',
              'tasteMatchScore',
              'wasteAwareNote',
              'ingredients',
              'instructions',
              'nutrition',
            ],
          },
        },
      },
    });

    const rawList = JSON.parse((response.text ?? '[]').trim());
    if (!Array.isArray(rawList)) return [];

    const suitableIdSet = new Set(suitableItems.map((i) => i.id));
    const validated: GeneratedRecipeCandidate[] = [];

    for (const item of rawList) {
      const normalizedIngredients: RecipeIngredientItem[] = Array.isArray(
        item.ingredients
      )
        ? item.ingredients.map(
            (ing: {
              name?: string;
              quantity?: string;
              availableInInventory?: boolean;
              inventoryItemId?: string;
            }) => {
              const matchedById =
                ing.inventoryItemId && suitableIdSet.has(ing.inventoryItemId)
                  ? ing.inventoryItemId
                  : null;
              const matchedByName =
                !matchedById && ing.name
                  ? suitableItems.find((inv) =>
                      ing
                        .name!.toLowerCase()
                        .includes(inv.name.toLowerCase()) ||
                      inv.name.toLowerCase().includes(ing.name!.toLowerCase())
                    )?.id ?? null
                  : matchedById;

              return {
                name: String(ing.name || 'Ingredient'),
                quantity: String(ing.quantity || 'to taste'),
                availableInInventory: Boolean(matchedByName),
                inventoryItemId: matchedByName,
              };
            }
          )
        : [];

      const nutrition: RecipeNutritionInfo = {
        calories: Math.max(0, Number(item.nutrition?.calories) || 350),
        proteinGrams: Math.max(0, Number(item.nutrition?.proteinGrams) || 18),
        carbsGrams: Math.max(0, Number(item.nutrition?.carbsGrams) || 38),
        fatGrams: Math.max(0, Number(item.nutrition?.fatGrams) || 14),
        fiberGrams: Math.max(0, Number(item.nutrition?.fiberGrams) || 6),
        sodiumMg:
          typeof item.nutrition?.sodiumMg === 'number'
            ? Math.max(0, item.nutrition.sodiumMg)
            : undefined,
        highlights: Array.isArray(item.nutrition?.highlights)
          ? item.nutrition.highlights.slice(0, 3).map(String)
          : ['Balanced home-cooked estimate'],
        uncertaintyNote: String(
          item.nutrition?.uncertaintyNote ||
            'Estimated values vary by exact brands, portion sizes, and cooking oils used.'
        ),
      };

      // Stage 2 Deterministic Validation via DietaryCompatibilityService
      const compatibility = dietaryCompatibilityService.evaluateRecipe({
        title: String(item.title || 'Home Kitchen Recipe'),
        ingredients: normalizedIngredients,
        nutrition,
        profile: input.profile,
      });

      // Strict allergen gate: never recommend a recipe that trips an allergen block
      if (!compatibility.isSafeToRecommend) {
        continue;
      }

      validated.push({
        title: String(item.title || 'Home Kitchen Recipe'),
        prepMinutes: Math.max(5, Number(item.prepMinutes) || 20),
        servings: Math.max(1, Number(item.servings) || 2),
        healthMatchScore: Math.min(
          100,
          Math.max(0, Number(item.healthMatchScore) || input.healthPriority)
        ),
        tasteMatchScore: Math.min(
          100,
          Math.max(0, Number(item.tasteMatchScore) || input.tastePriority)
        ),
        wasteAwareNote: String(
          item.wasteAwareNote || 'Built around your suitable inventory'
        ),
        ingredients: normalizedIngredients,
        instructions: Array.isArray(item.instructions)
          ? item.instructions.map(String).filter(Boolean)
          : ['Prepare ingredients and cook thoroughly until done.'],
        nutrition,
        compatibilityWarnings: compatibility.warnings,
      });
    }

    return validated;
  }

  async suggestSubstitutions(input: {
    recipeTitle: string;
    ingredientName: string;
    inventory: InventoryCandidateItem[];
    profile: NutritionProfileInput;
  }) {
    const suitableNames = input.inventory
      .filter((i) => i.latestSuitability === 'suitable_for_use')
      .map((i) => i.name);

    const exclusionParts = [];
    if (input.profile.enabled) {
      if (input.profile.allergies.length > 0) {
        exclusionParts.push(`STRICTLY EXCLUDE ALLERGENS: ${input.profile.allergies.join(', ')}.`);
      }
      if (input.profile.medicalConditions && input.profile.medicalConditions.length > 0) {
        exclusionParts.push(`HONOR MEDICAL CONDITIONS: ${input.profile.medicalConditions.join(', ')}.`);
      }
      if (input.profile.dietaryPreferences.length > 0) {
        exclusionParts.push(`HONOR PREFERENCES: ${input.profile.dietaryPreferences.join(', ')}.`);
      }
    }
    const exclusionLine = exclusionParts.join(' ');

    const response = await generateContentWithRetry({
      model: NUTRISCAN_AI_MODEL,
      contents: `Suggest 3 practical culinary substitutions for "${input.ingredientName}" in "${input.recipeTitle}".
Available suitable items in user inventory: ${suitableNames.length > 0 ? suitableNames.join(', ') : 'None'}.
${exclusionLine}
Provide exact substitution ratio and a concise nutritional property note (never make medical claims).`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            substitutions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  substitute: { type: Type.STRING },
                  ratio: { type: Type.STRING },
                  inInventory: { type: Type.BOOLEAN },
                  nutritionNote: { type: Type.STRING },
                },
                required: [
                  'substitute',
                  'ratio',
                  'inInventory',
                  'nutritionNote',
                ],
              },
            },
          },
          required: ['substitutions'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    const rawSubs = Array.isArray(parsed.substitutions)
      ? parsed.substitutions
      : [];

    // Deterministic safety filter on substitutions as well
    const safeSubs = rawSubs.filter((s: { substitute?: string }) => {
      const check = dietaryCompatibilityService.evaluateRecipe({
        title: input.recipeTitle,
        ingredients: [
          {
            name: String(s.substitute || ''),
            quantity: '',
            availableInInventory: false,
          },
        ],
        nutrition: {
          calories: 0,
          proteinGrams: 0,
          carbsGrams: 0,
          fatGrams: 0,
          fiberGrams: 0,
          highlights: [],
          uncertaintyNote: '',
        },
        profile: input.profile,
      });
      return check.isSafeToRecommend;
    });

    return {
      ingredient: input.ingredientName,
      substitutions: safeSubs.map(
        (s: {
          substitute: string;
          ratio: string;
          inInventory: boolean;
          nutritionNote: string;
        }) => ({
          substitute: String(s.substitute),
          ratio: String(s.ratio),
          inInventory: suitableNames.some((n) =>
            String(s.substitute).toLowerCase().includes(n.toLowerCase())
          ),
          nutritionNote: String(s.nutritionNote),
        })
      ),
    };
  }
}

// Service 6: Independent Nutritional Analysis Service
export class GeminiNutritionalAnalysisService
  implements INutritionalAnalysisService
{
  async analyzeRecipeNutrition(input: {
    title: string;
    servings: number;
    ingredients: RecipeIngredientItem[];
  }): Promise<RecipeNutritionInfo> {
    const list = input.ingredients
      .map((i) => `- ${i.quantity} ${i.name}`)
      .join('\n');

    const response = await generateContentWithRetry({
      model: NUTRISCAN_AI_MODEL,
      contents: `Estimate per-serving nutrition for "${input.title}" (${input.servings} servings) with ingredients:\n${list}\nNever make medical or diagnostic claims. Explain 2-3 factual nutritional properties and state an uncertainty note.`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            calories: { type: Type.INTEGER },
            proteinGrams: { type: Type.INTEGER },
            carbsGrams: { type: Type.INTEGER },
            fatGrams: { type: Type.INTEGER },
            fiberGrams: { type: Type.INTEGER },
            sodiumMg: { type: Type.INTEGER },
            highlights: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            uncertaintyNote: { type: Type.STRING },
          },
          required: [
            'calories',
            'proteinGrams',
            'carbsGrams',
            'fatGrams',
            'fiberGrams',
            'highlights',
            'uncertaintyNote',
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    return {
      calories: Math.max(0, Number(parsed.calories) || 0),
      proteinGrams: Math.max(0, Number(parsed.proteinGrams) || 0),
      carbsGrams: Math.max(0, Number(parsed.carbsGrams) || 0),
      fatGrams: Math.max(0, Number(parsed.fatGrams) || 0),
      fiberGrams: Math.max(0, Number(parsed.fiberGrams) || 0),
      sodiumMg:
        typeof parsed.sodiumMg === 'number'
          ? Math.max(0, parsed.sodiumMg)
          : undefined,
      highlights: Array.isArray(parsed.highlights)
        ? parsed.highlights.slice(0, 3).map(String)
        : [],
      uncertaintyNote: String(
        parsed.uncertaintyNote ||
          'Nutritional estimates are approximate and not a substitute for clinical dietary advice.'
      ),
    };
  }
}

export const recipeIntelligenceService = new GeminiRecipeIntelligenceService();
export const nutritionalAnalysisService =
  new GeminiNutritionalAnalysisService();
