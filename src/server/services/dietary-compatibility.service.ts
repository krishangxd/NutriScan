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

// Service 7: Independent Deterministic Dietary Compatibility Service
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
          detail: `Ingredient list references "${hit}", which conflicts with your declared ${allergen} allergy. Exclude or substitute before cooking.`,
        });
      }
    }

    // Always append a cross-contact notice when user has declared allergies
    if (input.profile.allergies.length > 0 && !blocked) {
      warnings.push({
        severity: 'info',
        category: 'cross_contact',
        label: 'Cross-contact verification',
        detail: `No direct ${input.profile.allergies.join(', ')} listed. Always verify packaged sauce, spice, and grain labels for shared-facility cross-contact warnings.`,
      });
    }

    // 2. Intolerance Checks
    for (const intolerance of input.profile.intolerances) {
      const hit = matchTerms(haystack, intolerance);
      if (hit) {
        warnings.push({
          severity: 'warning',
          category: 'intolerance',
          label: `Intolerance note: ${intolerance}`,
          detail: `Contains "${hit}", which may conflict with your ${intolerance} intolerance. Use Substitute Ingredients if needed.`,
        });
      }
    }

    // 3. Dietary Preference Checks
    const prefsLower = input.profile.dietaryPreferences.map((p) =>
      p.toLowerCase()
    );
    if (prefsLower.includes('vegan')) {
      const hit = ANIMAL_PRODUCT_TERMS.find((t) => haystack.includes(t));
      if (hit) {
        warnings.push({
          severity: 'warning',
          category: 'preference',
          label: 'Non-vegan ingredient',
          detail: `Contains "${hit}", which may not align with a vegan preference.`,
        });
      }
    } else if (prefsLower.includes('vegetarian')) {
      const hit = [
        ...MEAT_TERMS,
        ...ALLERGEN_SYNONYMS.fish,
        ...ALLERGEN_SYNONYMS.shellfish,
      ].find((t) => haystack.includes(t));
      if (hit) {
        warnings.push({
          severity: 'warning',
          category: 'preference',
          label: 'Non-vegetarian ingredient',
          detail: `Contains "${hit}", which may not align with a vegetarian preference.`,
        });
      }
    }

    // 4. User-provided restrictions (non-diagnostic checks)
    const restrictionsLower = input.profile.customRestrictions.map((r) =>
      r.toLowerCase()
    );
    if (
      restrictionsLower.some((r) => r.includes('sodium')) &&
      typeof input.nutrition.sodiumMg === 'number' &&
      input.nutrition.sodiumMg > 650
    ) {
      warnings.push({
        severity: 'warning',
        category: 'restriction',
        label: 'Higher estimated sodium',
        detail: `Estimated ~${input.nutrition.sodiumMg} mg sodium per serving. Consider low-sodium seasonings or reducing added salt.`,
      });
    }

    return {
      isSafeToRecommend: !blocked,
      warnings,
    };
  }
}

export const dietaryCompatibilityService =
  new RuleBasedDietaryCompatibilityService();
