import { Type, ThinkingLevel } from '@google/genai';
import { generateContentWithRetry, NUTRISCAN_AI_MODEL } from './gemini-client';
import type {
  FoodNutrientEstimate,
  MedicalConditionGuidance,
  MedicalVerdict,
  ModelCapabilities,
  ScanUserContext,
} from '../../lib/types';

export interface ClassificationResult {
  isFoodDetected: boolean;
  detectedName: string;
  detectedCategory: string;
  alternativeCandidates: string[];
  classificationConfidence: number;
  suggestedStorageLocation: string;
  suggestedQuantityAmount: string;
  suggestedQuantityUnit: string;
  clarifyingQuestions: string[];
}

export interface VisualConditionResult {
  visibleConditionSummary: string;
  abnormalities: string[];
  hasConcerningVisualCues: boolean;
}

export interface FreshnessEstimationResult {
  estimatedFreshnessWindow: string;
  freshnessStatusLabel:
    | 'Peak'
    | 'Fresh'
    | 'Use soon'
    | 'Inspect carefully'
    | 'Avoid use';
  suitabilityStatus:
    | 'suitable_for_use'
    | 'inspect_carefully'
    | 'do_not_recommend';
  storageRecommendation: string;
  caloriesEstimate: string;
}

export interface ComprehensiveAssessmentResult {
  visualCondition: VisualConditionResult;
  freshness: FreshnessEstimationResult;
  nutrients: FoodNutrientEstimate;
  keyNutrients: string[];
  medicalGuidance: MedicalConditionGuidance[];
}

export interface UncertaintyAssessmentResult {
  confidenceScore: number;
  uncertaintyLevel: 'Low uncertainty' | 'Moderate uncertainty' | 'High uncertainty';
  uncertaintyNotes: string;
  modelCapabilities: ModelCapabilities;
}

const VALID_CATEGORIES = new Set([
  'produce',
  'dairy',
  'bakery',
  'protein',
  'pantry',
  'prepared',
  'beverage',
  'other',
]);

const DEFAULT_MEDICAL_CONDITIONS = [
  'Type 2 Diabetes',
  'Hypertension (High BP)',
  'High Cholesterol',
  'Kidney Disease (CKD)',
];

function normalizeVerdict(raw: unknown): MedicalVerdict {
  const s = String(raw || '').toLowerCase();
  if (s.includes('avoid') || s.includes('no') || s.includes('limit strictly')) {
    return 'Generally avoid';
  }
  if (s.includes('compatible') || s.includes('suitable') || s.includes('yes')) {
    return 'Generally compatible';
  }
  return 'Eat with caution';
}

export function buildKeyNutrientsList(nutrients: FoodNutrientEstimate): string[] {
  const macros = [
    `Calories: ~${nutrients.calories} kcal (${nutrients.servingBasis})`,
    `Protein: ~${nutrients.proteinGrams}g`,
    `Carbs: ~${nutrients.carbsGrams}g`,
    `Fat: ~${nutrients.fatGrams}g`,
    `Fiber: ~${nutrients.fiberGrams}g`,
    `Sugar: ~${nutrients.sugarGrams}g`,
    `Sodium: ~${nutrients.sodiumMg}mg`,
  ];
  const micros = nutrients.vitaminsAndMinerals
    .map((m) => m.trim())
    .filter(Boolean)
    .slice(0, 7);
  return [...macros, ...micros].slice(0, 14);
}

// Service 1: Fast Food Classification Service (ThinkingLevel.LOW for rapid turnaround)
export class GeminiFoodClassificationService {
  async classify(
    imageBase64: string,
    mimeType: string
  ): Promise<ClassificationResult> {
    const response = await generateContentWithRetry({
      model: NUTRISCAN_AI_MODEL,
      contents: {
        parts: [
          { inlineData: { mimeType, data: imageBase64 } },
          {
            text: 'Identify the primary food item visible in this photo concisely. Do NOT assess food safety. If no food is visible, set isFoodDetected to false. Pick detectedCategory from: produce, dairy, bakery, protein, pantry, prepared, beverage, other. Suggest storage location (Fridge, Crisper Drawer, Freezer, Pantry, Countertop, Cool Dark Shelf) and 2 short context questions.',
          },
        ],
      },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            isFoodDetected: { type: Type.BOOLEAN },
            detectedName: { type: Type.STRING },
            detectedCategory: { type: Type.STRING },
            alternativeCandidates: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            classificationConfidence: { type: Type.INTEGER },
            suggestedStorageLocation: { type: Type.STRING },
            suggestedQuantityAmount: { type: Type.STRING },
            suggestedQuantityUnit: { type: Type.STRING },
            clarifyingQuestions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: [
            'isFoodDetected',
            'detectedName',
            'detectedCategory',
            'alternativeCandidates',
            'classificationConfidence',
            'suggestedStorageLocation',
            'suggestedQuantityAmount',
            'suggestedQuantityUnit',
            'clarifyingQuestions',
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    const cat = VALID_CATEGORIES.has(String(parsed.detectedCategory || '').toLowerCase())
      ? String(parsed.detectedCategory).toLowerCase()
      : 'other';

    return {
      isFoodDetected: Boolean(parsed.isFoodDetected),
      detectedName: String(parsed.detectedName || 'Unidentified item'),
      detectedCategory: cat,
      alternativeCandidates: Array.isArray(parsed.alternativeCandidates)
        ? parsed.alternativeCandidates.slice(0, 3).map(String)
        : [],
      classificationConfidence: Math.min(
        100,
        Math.max(0, Number(parsed.classificationConfidence) || 50)
      ),
      suggestedStorageLocation: String(
        parsed.suggestedStorageLocation || 'Fridge'
      ),
      suggestedQuantityAmount: String(parsed.suggestedQuantityAmount || '1'),
      suggestedQuantityUnit: String(parsed.suggestedQuantityUnit || 'item'),
      clarifyingQuestions: Array.isArray(parsed.clarifyingQuestions)
        ? parsed.clarifyingQuestions.slice(0, 3).map(String)
        : [
            'When was this food purchased?',
            'Has the package been opened?',
          ],
    };
  }
}

// Service 2+3 Unified Fast Assessment: Visual Condition + Freshness + Nutrients + Medical Guidance in ONE call
export class GeminiComprehensiveFoodAssessmentService {
  async assess(input: {
    imageBase64: string;
    mimeType: string;
    foodName: string;
    category: string;
    userContext: ScanUserContext;
    medicalConditions?: string[];
  }): Promise<ComprehensiveAssessmentResult> {
    const conditionsToEvaluate =
      input.medicalConditions && input.medicalConditions.length > 0
        ? input.medicalConditions.slice(0, 8)
        : DEFAULT_MEDICAL_CONDITIONS;

    const contextLines = [
      `Food: ${input.foodName} (${input.category})`,
      `Purchase date: ${input.userContext.purchaseDate || 'Not provided'}`,
      `Opening date: ${input.userContext.openingDate || 'Not provided / Unopened'}`,
      `Storage location: ${input.userContext.storageLocation || 'Not provided'}`,
      `Storage conditions: ${input.userContext.storageConditions || 'Not provided'}`,
      `Medical conditions to evaluate: ${conditionsToEvaluate.join(', ')}`,
    ].join('\n');

    const response = await generateContentWithRetry({
      model: NUTRISCAN_AI_MODEL,
      contents: {
        parts: [
          { inlineData: { mimeType: input.mimeType, data: input.imageBase64 } },
          {
            text: `Perform a concise, accurate visual inspection, freshness window estimate, approximate nutrient estimate, and informational medical-condition suitability check for this food.

Context:
${contextLines}

STRICT SAFETY & ACCURACY RULES:
1. Visible Condition: Report only observable surface traits (color, bruising, wilting, mold-like spots, sliminess). NEVER claim food is guaranteed safe or pathogen-free.
2. Freshness & Suitability: Never give a guaranteed expiry date. If mold, rot, sliminess, or severe spoilage is visible, set hasConcerningVisualCues=true, suitabilityStatus="do_not_recommend", freshnessStatusLabel="Avoid use". For perishable items (dairy, protein, prepared) without dates, prefer "inspect_carefully".
3. Approximate Nutrients: Provide realistic approximate macros per standard serving (e.g., "per 100g" or "per 1 medium item") plus 4-6 key vitamins/minerals naturally present in "${input.foodName}".
4. Medical Condition Guidance: For EACH condition listed (${conditionsToEvaluate.join(', ')}), specify whether someone managing that condition can typically eat "${input.foodName}" using verdict EXACTLY one of: "Generally compatible", "Eat with caution", or "Generally avoid", plus a clear 1-sentence reason (e.g., glycemic load, sodium, potassium, purines, saturated fat, gluten, acidity). Never diagnose or tell users to stop medication.`,
          },
        ],
      },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            visibleConditionSummary: { type: Type.STRING },
            abnormalities: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            hasConcerningVisualCues: { type: Type.BOOLEAN },
            estimatedFreshnessWindow: { type: Type.STRING },
            freshnessStatusLabel: { type: Type.STRING },
            suitabilityStatus: { type: Type.STRING },
            storageRecommendation: { type: Type.STRING },
            caloriesEstimate: { type: Type.STRING },
            nutrients: {
              type: Type.OBJECT,
              properties: {
                servingBasis: { type: Type.STRING },
                calories: { type: Type.INTEGER },
                proteinGrams: { type: Type.NUMBER },
                carbsGrams: { type: Type.NUMBER },
                fatGrams: { type: Type.NUMBER },
                fiberGrams: { type: Type.NUMBER },
                sugarGrams: { type: Type.NUMBER },
                sodiumMg: { type: Type.INTEGER },
                vitaminsAndMinerals: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: [
                'servingBasis',
                'calories',
                'proteinGrams',
                'carbsGrams',
                'fatGrams',
                'fiberGrams',
                'sugarGrams',
                'sodiumMg',
                'vitaminsAndMinerals',
              ],
            },
            medicalGuidance: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  condition: { type: Type.STRING },
                  verdict: { type: Type.STRING },
                  reason: { type: Type.STRING },
                },
                required: ['condition', 'verdict', 'reason'],
              },
            },
          },
          required: [
            'visibleConditionSummary',
            'abnormalities',
            'hasConcerningVisualCues',
            'estimatedFreshnessWindow',
            'freshnessStatusLabel',
            'suitabilityStatus',
            'storageRecommendation',
            'caloriesEstimate',
            'nutrients',
            'medicalGuidance',
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());

    const abnormalities = Array.isArray(parsed.abnormalities)
      ? parsed.abnormalities.map(String).filter(Boolean).slice(0, 10)
      : [];
    const lowered = abnormalities.join(' ').toLowerCase();
    const hardConcern =
      Boolean(parsed.hasConcerningVisualCues) ||
      /mold|mould|fuzz|rot|spoil|slime|decay/.test(lowered);

    const visualCondition: VisualConditionResult = {
      visibleConditionSummary: String(
        parsed.visibleConditionSummary ||
          'Surface appearance was reviewed under current lighting conditions.'
      ),
      abnormalities,
      hasConcerningVisualCues: hardConcern,
    };

    let suitability: FreshnessEstimationResult['suitabilityStatus'] =
      parsed.suitabilityStatus === 'do_not_recommend'
        ? 'do_not_recommend'
        : parsed.suitabilityStatus === 'inspect_carefully'
          ? 'inspect_carefully'
          : 'suitable_for_use';

    let label: FreshnessEstimationResult['freshnessStatusLabel'] =
      parsed.freshnessStatusLabel === 'Peak' ||
      parsed.freshnessStatusLabel === 'Fresh' ||
      parsed.freshnessStatusLabel === 'Use soon' ||
      parsed.freshnessStatusLabel === 'Inspect carefully' ||
      parsed.freshnessStatusLabel === 'Avoid use'
        ? parsed.freshnessStatusLabel
        : 'Fresh';

    if (hardConcern) {
      suitability = 'do_not_recommend';
      label = 'Avoid use';
    }

    const roundOne = (n: unknown) => {
      const val = Number(n);
      return Number.isFinite(val) && val >= 0 ? Math.round(val * 10) / 10 : 0;
    };

    const rawNutrients = parsed.nutrients || {};
    const nutrients: FoodNutrientEstimate = {
      servingBasis: String(rawNutrients.servingBasis || 'per 100g'),
      calories: Math.max(0, Math.round(Number(rawNutrients.calories) || 0)),
      proteinGrams: roundOne(rawNutrients.proteinGrams),
      carbsGrams: roundOne(rawNutrients.carbsGrams),
      fatGrams: roundOne(rawNutrients.fatGrams),
      fiberGrams: roundOne(rawNutrients.fiberGrams),
      sugarGrams: roundOne(rawNutrients.sugarGrams),
      sodiumMg: Math.max(0, Math.round(Number(rawNutrients.sodiumMg) || 0)),
      vitaminsAndMinerals: Array.isArray(rawNutrients.vitaminsAndMinerals)
        ? rawNutrients.vitaminsAndMinerals.map(String).filter(Boolean).slice(0, 7)
        : [],
    };

    const rawGuidance = Array.isArray(parsed.medicalGuidance)
      ? parsed.medicalGuidance
      : [];
    const medicalGuidance: MedicalConditionGuidance[] = rawGuidance
      .slice(0, 10)
      .map((entry: { condition?: string; verdict?: string; reason?: string }) => ({
        condition: String(entry.condition || 'General Health').slice(0, 60),
        verdict: normalizeVerdict(entry.verdict),
        reason: String(
          entry.reason ||
            'Discuss individual portion suitability with a qualified healthcare professional.'
        ).slice(0, 180),
      }));

    const caloriesEstimate =
      String(parsed.caloriesEstimate || '').trim() ||
      `~${nutrients.calories} kcal ${nutrients.servingBasis}`;

    return {
      visualCondition,
      freshness: {
        estimatedFreshnessWindow: String(
          parsed.estimatedFreshnessWindow ||
            'Quality window depends on refrigeration temperature and handling.'
        ),
        freshnessStatusLabel: label,
        suitabilityStatus: suitability,
        storageRecommendation: String(
          parsed.storageRecommendation ||
            'Store cleanly at appropriate temperature and check aroma and texture before use.'
        ),
        caloriesEstimate,
      },
      nutrients,
      keyNutrients: buildKeyNutrientsList(nutrients),
      medicalGuidance,
    };
  }

  async checkFoodForCondition(input: {
    foodName: string;
    category: string;
    condition: string;
    keyNutrients?: string[];
  }): Promise<MedicalConditionGuidance> {
    const response = await generateContentWithRetry({
      model: NUTRISCAN_AI_MODEL,
      contents: `Provide concise informational nutrition guidance on whether a person managing "${input.condition}" can generally eat "${input.foodName}" (${input.category}).
${input.keyNutrients && input.keyNutrients.length > 0 ? `Known approximate nutrients: ${input.keyNutrients.join(', ')}.` : ''}
Choose verdict EXACTLY from: "Generally compatible", "Eat with caution", or "Generally avoid".
Provide a clear 1-2 sentence explanation referencing the relevant nutrient or dietary factor. Never diagnose or give medical prescriptions.`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            condition: { type: Type.STRING },
            verdict: { type: Type.STRING },
            reason: { type: Type.STRING },
          },
          required: ['condition', 'verdict', 'reason'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    return {
      condition: input.condition.trim().slice(0, 60),
      verdict: normalizeVerdict(parsed.verdict),
      reason: String(
        parsed.reason ||
          'Check portion size and consult your clinician for individualized guidance.'
      ).slice(0, 220),
    };
  }
}

// Service 4: Deterministic + Transparent Uncertainty Assessment Service
export class RuleBasedUncertaintyAssessmentService {
  evaluateUncertainty(input: {
    foodName: string;
    classificationConfidence: number;
    visualCondition: VisualConditionResult;
    userContext: ScanUserContext;
  }): UncertaintyAssessmentResult {
    let score = input.classificationConfidence;
    const notes: string[] = [];

    if (!input.userContext.purchaseDate) {
      score -= 8;
      notes.push('Purchase date was not provided, increasing freshness range uncertainty.');
    }
    if (!input.userContext.storageLocation) {
      score -= 6;
      notes.push('Storage location was not specified.');
    }
    if (input.visualCondition.abnormalities.length > 0) {
      notes.push(
        `Visible surface cues noted (${input.visualCondition.abnormalities.join(', ')}); inspect closely by smell and texture.`
      );
    } else {
      notes.push(
        'Camera angle and ambient lighting can obscure bruising, hidden underside wear, or interior changes.'
      );
    }

    const clamped = Math.min(95, Math.max(25, Math.round(score)));
    const uncertaintyLevel =
      clamped >= 80
        ? 'Low uncertainty'
        : clamped >= 60
          ? 'Moderate uncertainty'
          : 'High uncertainty';

    return {
      confidenceScore: clamped,
      uncertaintyLevel,
      uncertaintyNotes: notes.join(' '),
      modelCapabilities: {
        canDetermine: [
          `Likely food category, approximate macro/micronutrient profile for ${input.foodName}`,
          'Observable outer surface color, bruising, wilting, or mold-like patterns',
          'General storage tips and informational nutrition notes for medical conditions',
        ],
        cannotDetermine: [
          'Invisible bacteria (e.g., Salmonella, Listeria, E. coli) or toxins',
          'Internal spoilage, odor, firmness, or prior cold-chain temperature history',
          'A guaranteed expiry date or personalized clinical medical prescription',
        ],
      },
    };
  }
}

export const foodClassificationService = new GeminiFoodClassificationService();
export const comprehensiveFoodAssessmentService =
  new GeminiComprehensiveFoodAssessmentService();
export const uncertaintyAssessmentService =
  new RuleBasedUncertaintyAssessmentService();
