import { Type } from '@google/genai';
import { getGeminiClient, NUTRISCAN_AI_MODEL } from './gemini-client';
import type { ModelCapabilities, ScanUserContext } from '../../lib/types';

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

export interface UncertaintyAssessmentResult {
  confidenceScore: number;
  uncertaintyLevel: 'Low uncertainty' | 'Moderate uncertainty' | 'High uncertainty';
  uncertaintyNotes: string;
  modelCapabilities: ModelCapabilities;
}

export interface IFoodClassificationService {
  classify(imageBase64: string, mimeType: string): Promise<ClassificationResult>;
}

export interface IVisualConditionService {
  inspectSurface(
    imageBase64: string,
    mimeType: string,
    foodName: string
  ): Promise<VisualConditionResult>;
}

export interface IFreshnessEstimationService {
  estimateFreshness(input: {
    foodName: string;
    category: string;
    visualCondition: VisualConditionResult;
    userContext: ScanUserContext;
  }): Promise<FreshnessEstimationResult>;
}

export interface IUncertaintyAssessmentService {
  evaluateUncertainty(input: {
    foodName: string;
    classificationConfidence: number;
    visualCondition: VisualConditionResult;
    userContext: ScanUserContext;
  }): UncertaintyAssessmentResult;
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

// Service 1: Independent Food Classification Service
export class GeminiFoodClassificationService implements IFoodClassificationService {
  async classify(
    imageBase64: string,
    mimeType: string
  ): Promise<ClassificationResult> {
    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: NUTRISCAN_AI_MODEL,
      contents: {
        parts: [
          { inlineData: { mimeType, data: imageBase64 } },
          {
            text: 'Identify the primary food item visible in this photograph. Do NOT assess food safety. If no food is clearly visible, set isFoodDetected to false. Choose detectedCategory from: produce, dairy, bakery, protein, pantry, prepared, beverage, other. Provide 2-3 helpful context questions the user can answer (such as purchase date, opening date, or storage temperature).',
          },
        ],
      },
      config: {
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
            'How has it been stored (fridge, freezer, pantry, countertop)?',
          ],
    };
  }
}

// Service 2: Independent Visual Condition Detection Service
export class GeminiVisualConditionService implements IVisualConditionService {
  async inspectSurface(
    imageBase64: string,
    mimeType: string,
    foodName: string
  ): Promise<VisualConditionResult> {
    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: NUTRISCAN_AI_MODEL,
      contents: {
        parts: [
          { inlineData: { mimeType, data: imageBase64 } },
          {
            text: `Inspect only the visible surface appearance of "${foodName}" in this photograph. Look specifically for visible abnormalities such as mold-like patterns, discoloration, bruising, sliminess, shriveling, or physical surface damage. NEVER claim the food is safe to eat or free of pathogens. State only what is visually observable.`,
          },
        ],
      },
      config: {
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
          },
          required: [
            'visibleConditionSummary',
            'abnormalities',
            'hasConcerningVisualCues',
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    const abnormalities = Array.isArray(parsed.abnormalities)
      ? parsed.abnormalities.map(String).filter(Boolean)
      : [];

    const lowered = abnormalities.join(' ').toLowerCase();
    const hardConcern =
      Boolean(parsed.hasConcerningVisualCues) ||
      /mold|mould|fuzz|rot|spoil|slime|decay/.test(lowered);

    return {
      visibleConditionSummary: String(
        parsed.visibleConditionSummary ||
          'Surface appearance was reviewed under current lighting conditions.'
      ),
      abnormalities,
      hasConcerningVisualCues: hardConcern,
    };
  }
}

// Service 3: Independent Freshness Estimation Service (combines visual cues + user context)
export class GeminiFreshnessEstimationService
  implements IFreshnessEstimationService
{
  async estimateFreshness(input: {
    foodName: string;
    category: string;
    visualCondition: VisualConditionResult;
    userContext: ScanUserContext;
  }): Promise<FreshnessEstimationResult> {
    const ai = getGeminiClient();
    const contextSummary = [
      `Food: ${input.foodName} (${input.category})`,
      `Visible condition: ${input.visualCondition.visibleConditionSummary}`,
      `Visible abnormalities: ${input.visualCondition.abnormalities.length > 0 ? input.visualCondition.abnormalities.join(', ') : 'None clearly visible'}`,
      `Concerning visual cues flagged: ${input.visualCondition.hasConcerningVisualCues}`,
      input.userContext.purchaseDate
        ? `Purchase date: ${input.userContext.purchaseDate}`
        : 'Purchase date: Not provided',
      input.userContext.openingDate
        ? `Opening date: ${input.userContext.openingDate}`
        : 'Opening date: Not provided / Unopened',
      input.userContext.storageLocation
        ? `Storage location: ${input.userContext.storageLocation}`
        : 'Storage location: Not provided',
      input.userContext.storageConditions
        ? `Storage conditions: ${input.userContext.storageConditions}`
        : 'Storage conditions: Not provided',
    ].join('\n');

    const response = await ai.models.generateContent({
      model: NUTRISCAN_AI_MODEL,
      contents: `Given the observations and user-supplied storage history below, estimate typical home quality window and practical storage guidance.
STRICT SAFETY RULES:
- Never provide a guaranteed expiry date.
- Never claim the food is guaranteed safe to eat.
- If concerning visual cues (mold-like patterns, rot, sliminess, severe discoloration) are present, you MUST set suitabilityStatus to "do_not_recommend" and freshnessStatusLabel to "Avoid use".
- If dates/storage are missing for perishable items (protein, dairy, prepared), err on the side of caution ("inspect_carefully").

${contextSummary}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            estimatedFreshnessWindow: { type: Type.STRING },
            freshnessStatusLabel: { type: Type.STRING },
            suitabilityStatus: { type: Type.STRING },
            storageRecommendation: { type: Type.STRING },
            caloriesEstimate: { type: Type.STRING },
          },
          required: [
            'estimatedFreshnessWindow',
            'freshnessStatusLabel',
            'suitabilityStatus',
            'storageRecommendation',
            'caloriesEstimate',
          ],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());

    // Deterministic safety override: never mark visually concerning items suitable_for_use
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

    if (input.visualCondition.hasConcerningVisualCues) {
      suitability = 'do_not_recommend';
      label = 'Avoid use';
    }

    return {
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
      caloriesEstimate: String(
        parsed.caloriesEstimate || 'Approximate nutrition varies by serving size'
      ),
    };
  }
}

// Service 4: Deterministic + Transparent Uncertainty Assessment Service
export class RuleBasedUncertaintyAssessmentService
  implements IUncertaintyAssessmentService
{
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
          `Likely food category and type for ${input.foodName}`,
          'Observable outer surface color, bruising, wilting, or mold-like patterns',
          'General storage tips based on food type and your entered dates',
        ],
        cannotDetermine: [
          'Invisible bacteria (e.g., Salmonella, Listeria, E. coli) or toxins',
          'Internal spoilage, odor, firmness, or prior cold-chain temperature history',
          'A guaranteed expiry date or medical confirmation that food is safe to eat',
        ],
      },
    };
  }
}

export const foodClassificationService = new GeminiFoodClassificationService();
export const visualConditionService = new GeminiVisualConditionService();
export const freshnessEstimationService = new GeminiFreshnessEstimationService();
export const uncertaintyAssessmentService =
  new RuleBasedUncertaintyAssessmentService();
