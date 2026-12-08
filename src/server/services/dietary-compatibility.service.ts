import type {
  CompatibilityWarning,
  RecipeIngredientItem,
  RecipeNutritionInfo,
} from '../../lib/types';

export interface NutritionProfileInput {
  enabled: boolean;
  allergies: string[];
  intolerances: string[];
  dietaryPreferences: string[];
  medicalConditions?: string[];
  customRestrictions: string[];
  healthcareGuidanceNote?: string | null;
}

export interface IDietaryCompatibilityService {
  evaluateRecipe(input: {
    title: string;
    ingredients: RecipeIngredientItem[];
    nutrition: RecipeNutritionInfo;
    profile: NutritionProfileInput;
  }): {
    isSafeToRecommend: boolean;
    warnings: CompatibilityWarning[];
  };
}

// Deterministic allergen synonym dictionary — never rely solely on LLM compliance
const ALLERGEN_SYNONYMS: Record<string, string[]> = {
  'tree nuts': [
    'almond',
    'walnut',
    'cashew',
    'pecan',
    'pistachio',
    'hazelnut',
    'macadamia',
    'brazil nut',
    'pine nut',
    'pesto',
    'marzipan',
    'praline',
    'nut butter',
  ],
  peanuts: ['peanut', 'groundnut', 'satay', 'arachis'],
  shellfish: [
    'shrimp',
    'prawn',
    'crab',
    'lobster',
    'scallop',
    'clam',
    'mussel',
    'oyster',
    'crayfish',
    'krill',
  ],
  fish: [
    'salmon',
    'tuna',
    'cod',
    'trout',
    'halibut',
    'sardine',
    'anchovy',
    'mackerel',
    'tilapia',
    'fish sauce',
    'worcestershire',
  ],
  dairy: [
    'milk',
    'cheese',
    'butter',
    'cream',
    'yogurt',
    'yoghurt',
    'whey',
    'casein',
    'ghee',
    'parmesan',
    'mozzarella',
    'cheddar',
    'ricotta',
    'kefir',
    'lactose',
  ],
  lactose: [
    'milk',
    'cream',
    'yogurt',
    'yoghurt',
    'ice cream',
    'ricotta',
    'soft cheese',
    'whey',
  ],
  eggs: ['egg', 'mayonnaise', 'aioli', 'meringue', 'albumin'],
  gluten: [
    'wheat',
    'flour',
    'bread',
    'sourdough',
    'pasta',
    'noodle',
    'barley',
    'rye',
    'couscous',
    'farro',
    'seitan',
    'soy sauce',
    'panko',
    'breadcrumbs',
  ],
  wheat: [
    'wheat',
    'flour',
    'bread',
    'sourdough',
    'pasta',
    'couscous',
    'farro',
    'breadcrumbs',
  ],
  soy: ['soy', 'tofu', 'tempeh', 'edamame', 'miso', 'tamari', 'shoyu'],
  sesame: ['sesame', 'tahini', 'halva', 'gomashio', 'hummus'],
};

const MEAT_TERMS = [
  'chicken',
  'beef',
  'pork',
  'lamb',
  'turkey',
  'bacon',
  'sausage',
  'ham',
  'steak',
  'duck',
  'prosciutto',
  'mutton',
];

const HIGH_PURINE_TERMS = [
  'liver',
  'kidney',
  'anchovy',
  'sardine',
  'mackerel',
  'herring',
  'mussel',
  'scallop',
  'shrimp',
  'prawn',
  'crab',
  'bacon',
];

const HIGH_SUGAR_TERMS = [
  'white sugar',
  'brown sugar',
  'corn syrup',
  'frosting',
  'caramel',
  'candy',
  'sweetened condensed',
  'cake',
  'donut',
];

const REFLUX_TRIGGER_TERMS = [
  'habanero',
  'ghost pepper',
  'cayenne',
  'hot sauce',
  'chili oil',
  'deep-fried',
  'deep fried',
];

const ANIMAL_PRODUCT_TERMS = [
  ...MEAT_TERMS,
  ...ALLERGEN_SYNONYMS.fish,
  ...ALLERGEN_SYNONYMS.shellfish,
  ...ALLERGEN_SYNONYMS.dairy,
  ...ALLERGEN_SYNONYMS.eggs,
  'honey',
  'gelatin',
];

function matchTerms(haystack: string, key: string): string | null {
  const normalizedKey = key.trim().toLowerCase();
  if (!normalizedKey) return null;
  const terms = ALLERGEN_SYNONYMS[normalizedKey] ?? [normalizedKey];
  for (const term of [normalizedKey, ...terms]) {
    if (term.length >= 3 && haystack.includes(term)) {
      return term;
    }
  }
  return null;
}

// Service 7: Independent Deterministic Dietary & Medical Condition Compatibility Service
export class RuleBasedDietaryCompatibilityService
  implements IDietaryCompatibilityService
{
  evaluateRecipe(input: {
    title: string;
    ingredients: RecipeIngredientItem[];
    nutrition: RecipeNutritionInfo;
    profile: NutritionProfileInput;
  }): { isSafeToRecommend: boolean; warnings: CompatibilityWarning[] } {
    const warnings: CompatibilityWarning[] = [];

    const hasConditions =
      Array.isArray(input.profile.medicalConditions) &&
      input.profile.medicalConditions.length > 0;
    const hasPreferences = input.profile.dietaryPreferences.length > 0;
    const hasAllergies = input.profile.allergies.length > 0;
    const hasIntolerances = input.profile.intolerances.length > 0;
    const hasRestrictions = input.profile.customRestrictions.length > 0;

    if (
      !input.profile.enabled &&
      !hasConditions &&
      !hasAllergies &&
      !hasPreferences
    ) {
      return { isSafeToRecommend: true, warnings };
    }

    // Only enforce when profile is enabled
    if (!input.profile.enabled) {
      return { isSafeToRecommend: true, warnings };
    }

    const haystack = [
      input.title,
      ...input.ingredients.map((i) => `${i.name} ${i.quantity}`),
    ]
      .join(' ')
      .toLowerCase();

    let blocked = false;

    // 1. Strict Allergen Exclusion
    for (const allergen of input.profile.allergies) {
      const hit = matchTerms(haystack, allergen);
      if (hit) {
        blocked = true;
        warnings.push({
          severity: 'block',
          category: 'allergen',
          label: `Allergen detected: ${allergen}`,
          detail: `Ingredient list references "${hit}", which conflicts with your declared ${allergen} allergy.`,
        });
      }
    }

    if (hasAllergies && !blocked) {
      warnings.push({
        severity: 'info',
        category: 'cross_contact',
        label: 'Cross-contact verification',
        detail: `No direct ${input.profile.allergies.join(', ')} listed. Always verify packaged labels for shared-facility cross-contact warnings.`,
      });
    }

    // 2. Strict Intolerance Checks
    if (hasIntolerances) {
      for (const intolerance of input.profile.intolerances) {
        const hit = matchTerms(haystack, intolerance);
        if (hit) {
          blocked = true;
          warnings.push({
            severity: 'block',
            category: 'intolerance',
            label: `Intolerance conflict: ${intolerance}`,
            detail: `Contains "${hit}", which conflicts with your ${intolerance} intolerance.`,
          });
        }
      }
    }

    // 3. Strict Dietary Preference Enforcement (only recommend matching recipes)
    const prefsLower = input.profile.dietaryPreferences.map((p) =>
      p.toLowerCase()
    );
    if (prefsLower.includes('vegan')) {
      const hit = ANIMAL_PRODUCT_TERMS.find((t) => haystack.includes(t));
      if (hit) {
        blocked = true;
        warnings.push({
          severity: 'block',
          category: 'preference',
          label: 'Non-vegan ingredient',
          detail: `Contains "${hit}", excluded by your Vegan preference.`,
        });
      }
    } else if (prefsLower.includes('vegetarian')) {
      const hit = [
        ...MEAT_TERMS,
        ...ALLERGEN_SYNONYMS.fish,
        ...ALLERGEN_SYNONYMS.shellfish,
      ].find((t) => haystack.includes(t));
      if (hit) {
        blocked = true;
        warnings.push({
          severity: 'block',
          category: 'preference',
          label: 'Non-vegetarian ingredient',
          detail: `Contains "${hit}", excluded by your Vegetarian preference.`,
        });
      }
    } else if (prefsLower.includes('pescatarian')) {
      const hit = MEAT_TERMS.find((t) => haystack.includes(t));
      if (hit) {
        blocked = true;
        warnings.push({
          severity: 'block',
          category: 'preference',
          label: 'Non-pescatarian ingredient',
          detail: `Contains "${hit}", excluded by your Pescatarian preference.`,
        });
      }
    }

    // 4. Strict Medical Condition Guardrails
    const conditionsLower = (input.profile.medicalConditions ?? []).map((c) =>
      c.toLowerCase()
    );
    for (const cond of conditionsLower) {
      if (cond.includes('celiac')) {
        const hit = matchTerms(haystack, 'gluten');
        if (hit) {
          blocked = true;
          warnings.push({
            severity: 'block',
            category: 'medical_condition',
            label: 'Celiac Disease conflict',
            detail: `Contains "${hit}" (gluten), strictly excluded for Celiac Disease.`,
          });
        }
      }

      if (cond.includes('diabetes') || cond.includes('pcos') || cond.includes('insulin')) {
        const sugarHit = HIGH_SUGAR_TERMS.find((t) => haystack.includes(t));
        if (sugarHit) {
          blocked = true;
          warnings.push({
            severity: 'block',
            category: 'medical_condition',
            label: 'Blood-sugar conflict',
            detail: `Contains "${sugarHit}", excluded to align with glycemic management.`,
          });
        } else if (input.nutrition.carbsGrams > 65 && input.nutrition.fiberGrams < 5) {
          warnings.push({
            severity: 'warning',
            category: 'medical_condition',
            label: 'Monitor glycemic portion',
            detail: `Estimated ${input.nutrition.carbsGrams}g carbs with ${input.nutrition.fiberGrams}g fiber. Consider a smaller portion or extra leafy greens.`,
          });
        }
      }

      if (cond.includes('hypertension') || cond.includes('high bp') || cond.includes('heart')) {
        if (typeof input.nutrition.sodiumMg === 'number' && input.nutrition.sodiumMg > 700) {
          blocked = true;
          warnings.push({
            severity: 'block',
            category: 'medical_condition',
            label: 'High sodium excluded',
            detail: `Estimated ~${input.nutrition.sodiumMg}mg sodium exceeds low-sodium guidance for blood pressure/heart care.`,
          });
        } else if (typeof input.nutrition.sodiumMg === 'number' && input.nutrition.sodiumMg > 500) {
          warnings.push({
            severity: 'warning',
            category: 'medical_condition',
            label: 'Watch added salt',
            detail: `Estimated ~${input.nutrition.sodiumMg}mg sodium per serving. Use herbs or lemon instead of extra salt.`,
          });
        }
      }

      if (cond.includes('gout') || cond.includes('uric')) {
        const purineHit = HIGH_PURINE_TERMS.find((t) => haystack.includes(t));
        if (purineHit) {
          blocked = true;
          warnings.push({
            severity: 'block',
            category: 'medical_condition',
            label: 'High-purine ingredient excluded',
            detail: `Contains "${purineHit}", excluded for Gout / high uric acid management.`,
          });
        }
      }

      if (cond.includes('kidney') || cond.includes('ckd')) {
        if (typeof input.nutrition.sodiumMg === 'number' && input.nutrition.sodiumMg > 600) {
          blocked = true;
          warnings.push({
            severity: 'block',
            category: 'medical_condition',
            label: 'Kidney-friendly sodium limit',
            detail: `Estimated ~${input.nutrition.sodiumMg}mg sodium is too high for kidney-conscious guidance.`,
          });
        } else {
          warnings.push({
            severity: 'info',
            category: 'medical_condition',
            label: 'Kidney care reminder',
            detail: 'Verify potassium and phosphorus portions against your nephrology dietitian plan.',
          });
        }
      }

      if (cond.includes('gerd') || cond.includes('reflux')) {
        const refluxHit = REFLUX_TRIGGER_TERMS.find((t) => haystack.includes(t));
        if (refluxHit) {
          blocked = true;
          warnings.push({
            severity: 'block',
            category: 'medical_condition',
            label: 'Acid reflux trigger excluded',
            detail: `Contains "${refluxHit}", excluded for GERD / acid reflux comfort.`,
          });
        }
      }
    }

    // 5. Custom restrictions
    if (hasRestrictions) {
      const restrictionsLower = input.profile.customRestrictions.map((r) =>
        r.toLowerCase()
      );
      if (
        restrictionsLower.some((r) => r.includes('sodium')) &&
        typeof input.nutrition.sodiumMg === 'number' &&
        input.nutrition.sodiumMg > 650
      ) {
        blocked = true;
        warnings.push({
          severity: 'block',
          category: 'restriction',
          label: 'Higher estimated sodium',
          detail: `Estimated ~${input.nutrition.sodiumMg}mg sodium conflicts with your low-sodium restriction.`,
        });
      }
    }

    return {
      isSafeToRecommend: !blocked,
      warnings,
    };
  }
}

export const dietaryCompatibilityService =
  new RuleBasedDietaryCompatibilityService();
