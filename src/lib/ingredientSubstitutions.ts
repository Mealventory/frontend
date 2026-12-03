import type { FoodItem, StorageZone } from '../types';

export const SUBSTITUTION_DISCLAIMER =
  'Culinary guidance only — does not claim allergy safety or nutritional equivalence.';

export type SubstitutionTier = 'equivalent' | 'approximate' | 'not_recommended';
export type UnitKind = 'volume' | 'weight' | 'count' | 'unknown';
export type UnavailableReason =
  | 'expired'
  | 'insufficient_stock'
  | 'incompatible_unit'
  | 'not_recommended';

export interface SubstitutionRule {
  targetAliases: string[];
  substituteAliases: string[];
  tier: SubstitutionTier;
  ratioNote: string;
  whyItWorks: string;
  limitations: string;
  sourceNote: string;
  expectedUnitKind?: Exclude<UnitKind, 'unknown'>;
  minAmount?: number;
}

export interface SubstitutionCandidate {
  key: string;
  missingIngredient: string;
  pantryItemId: string;
  pantryItemName: string;
  storageZone: StorageZone | 'pantry';
  quantity: string;
  daysLeft: number;
  tier: SubstitutionTier;
  ratioNote: string;
  whyItWorks: string;
  limitations: string;
  sourceNote: string;
  available: boolean;
  unavailableReason: UnavailableReason | null;
}

export interface IngredientSubstitutionGroup {
  ingredient: string;
  hasDocumentedOptions: boolean;
  candidates: SubstitutionCandidate[];
}

export interface ConfirmedSubstitution {
  missingIngredient: string;
  pantryItemId: string;
  pantryItemName: string;
  tier: SubstitutionTier;
  ratioNote: string;
}

export const REVIEWED_SUBSTITUTIONS: SubstitutionRule[] = [
  {
    targetAliases: ['buttermilk'],
    substituteAliases: ['greek yogurt', 'yogurt', 'plain yogurt'],
    tier: 'equivalent',
    ratioNote: 'Use 3/4 cup yogurt thinned with 1/4 cup water per 1 cup buttermilk',
    whyItWorks: 'Provides similar acidity and thickness for tender baked goods.',
    limitations: 'Best in baking and pancakes; skip in cold drinks.',
    sourceNote: 'Culinary baking reference',
    expectedUnitKind: 'volume',
    minAmount: 0.25,
  },
  {
    targetAliases: ['buttermilk'],
    substituteAliases: ['whole milk', 'milk'],
    tier: 'approximate',
    ratioNote: 'Use 1 cup milk with 1 tbsp lemon juice or vinegar',
    whyItWorks: 'Acidulated milk mimics buttermilk tang and leavening reaction.',
    limitations: 'Slightly thinner body than cultured buttermilk.',
    sourceNote: 'Standard kitchen reference',
    expectedUnitKind: 'volume',
    minAmount: 0.25,
  },
  {
    targetAliases: ['sour cream'],
    substituteAliases: ['greek yogurt', 'yogurt'],
    tier: 'equivalent',
    ratioNote: '1:1 swap by volume',
    whyItWorks: 'Matches creamy tang and moisture in dips, sauces, and baking.',
    limitations: 'Can curdle over high direct heat; stir in off heat.',
    sourceNote: 'Culinary dairy reference',
    expectedUnitKind: 'volume',
    minAmount: 0.25,
  },
  {
    targetAliases: ['heavy cream', 'whipping cream'],
    substituteAliases: ['whole milk', 'milk'],
    tier: 'approximate',
    ratioNote: 'Use 3/4 cup milk + 1/4 cup melted butter per 1 cup cream (sauces only)',
    whyItWorks: 'Restores richness in cooked soups and pasta sauces.',
    limitations: 'Will not whip into stiff peaks.',
    sourceNote: 'Culinary sauce reference',
    expectedUnitKind: 'volume',
    minAmount: 0.5,
  },
  {
    targetAliases: ['heavy cream', 'whipping cream'],
    substituteAliases: ['water'],
    tier: 'not_recommended',
    ratioNote: 'Not recommended for cream or whipping',
    whyItWorks: 'Lacks fat and dairy solids needed for richness or structure.',
    limitations: 'Results in watery texture and cannot emulsify.',
    sourceNote: 'Culinary negative-guidance note',
  },
  {
    targetAliases: ['whole milk', 'milk'],
    substituteAliases: ['greek yogurt', 'evaporated milk'],
    tier: 'approximate',
    ratioNote: '1/2 cup yogurt + 1/2 cup water per 1 cup milk',
    whyItWorks: 'Keeps dairy proteins and moisture balanced in batters.',
    limitations: 'Adds mild tang compared with fresh milk.',
    sourceNote: 'Standard kitchen reference',
    expectedUnitKind: 'volume',
    minAmount: 0.25,
  },
  {
    targetAliases: ['sharp cheddar', 'cheddar', 'cheddar cheese'],
    substituteAliases: ['monterey jack', 'gouda', 'mozzarella', 'parmesan'],
    tier: 'approximate',
    ratioNote: '1:1 by weight or shredded volume',
    whyItWorks: 'Melts cleanly and provides savory richness.',
    limitations: 'Milder flavor than aged sharp cheddar; adjust salt if using parmesan.',
    sourceNote: 'Cheese melting reference',
    expectedUnitKind: 'weight',
    minAmount: 1,
  },
  {
    targetAliases: ['butter', 'unsalted butter'],
    substituteAliases: ['olive oil', 'vegetable oil', 'coconut oil'],
    tier: 'approximate',
    ratioNote: 'Use 3/4 tbsp oil per 1 tbsp butter',
    whyItWorks: 'Supplies fat for sautéing and moist quick breads.',
    limitations: 'Not suitable for creaming with sugar or laminated pastry.',
    sourceNote: 'Culinary fat conversion note',
    expectedUnitKind: 'volume',
    minAmount: 0.25,
  },
  {
    targetAliases: ['fresh parsley', 'parsley', 'cilantro', 'fresh basil', 'basil'],
    substituteAliases: ['baby spinach', 'spinach', 'dried parsley', 'dried basil', 'oregano'],
    tier: 'approximate',
    ratioNote: 'Use 1 tsp dried herb per 1 tbsp fresh, or finely chopped greens for color',
    whyItWorks: 'Adds herbaceous or fresh green notes to savory dishes.',
    limitations: 'Different aromatic profile when swapping herb varieties.',
    sourceNote: 'Herb equivalence guide',
  },
  {
    targetAliases: ['lemon juice'],
    substituteAliases: ['lime juice', 'apple cider vinegar', 'white vinegar'],
    tier: 'approximate',
    ratioNote: '1:1 for lime juice; 1/2 amount for vinegar',
    whyItWorks: 'Balances richness with bright acidity.',
    limitations: 'Vinegar lacks citrus aroma; best in dressings and marinades.',
    sourceNote: 'Acidity balancing guide',
    expectedUnitKind: 'volume',
    minAmount: 0.25,
  },
  {
    targetAliases: ['honey'],
    substituteAliases: ['maple syrup', 'brown sugar'],
    tier: 'equivalent',
    ratioNote: '1:1 swap for maple syrup',
    whyItWorks: 'Comparable liquid sweetness and browning behavior.',
    limitations: 'Maple flavor is noticeable in unspiced glazes.',
    sourceNote: 'Sweetener reference',
    expectedUnitKind: 'volume',
    minAmount: 0.25,
  },
  {
    targetAliases: ['breadcrumbs', 'panko'],
    substituteAliases: ['sourdough bread', 'bread', 'rolled oats', 'oats'],
    tier: 'approximate',
    ratioNote: 'Pulse toasted bread or oats 1:1 by volume',
    whyItWorks: 'Provides binding and crisp topping texture.',
    limitations: 'Coarser crumb unless finely ground.',
    sourceNote: 'Pantry binder guide',
  },
  {
    targetAliases: ['shallots', 'shallot'],
    substituteAliases: ['yellow onion', 'red onion', 'onion', 'garlic'],
    tier: 'equivalent',
    ratioNote: 'Use 2 tbsp finely minced onion per 1 medium shallot',
    whyItWorks: 'Provides allium base sweetness when sautéed.',
    limitations: 'Onions are sharper raw; cook gently to mellow.',
    sourceNote: 'Allium swap guide',
  },
  {
    targetAliases: ['free range eggs', 'eggs', 'egg'],
    substituteAliases: ['greek yogurt', 'yogurt', 'applesauce'],
    tier: 'approximate',
    ratioNote: '1/4 cup yogurt or applesauce per 1 egg in baking',
    whyItWorks: 'Binds moisture in muffins and cakes.',
    limitations: 'Not usable for omelets, scrambles, or meringues.',
    sourceNote: 'Baking binder guide',
    expectedUnitKind: 'volume',
    minAmount: 0.25,
  },
];

function normalizeText(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

export function parsePantryQuantity(raw: string): { amount: number; unitKind: UnitKind } {
  const cleaned = normalizeText(raw || '');
  const match = cleaned.match(/^(\d+(?:\.\d+)?)\s*(.*)$/);
  const amount = match ? Number(match[1]) : 1;
  const unit = (match?.[2] || '').trim();

  if (
    /\b(cup|cups|tbsp|tsp|ml|l|liter|liters|fl oz|pint|pints|quart|quarts|gallon|gallons)\b/.test(
      unit
    )
  ) {
    return { amount: Number.isFinite(amount) ? amount : 0, unitKind: 'volume' };
  }
  if (/\b(oz|lb|lbs|pound|pounds|g|gram|grams|kg|block|loaf|bag|box)\b/.test(unit)) {
    return { amount: Number.isFinite(amount) ? amount : 0, unitKind: 'weight' };
  }
  if (/\b(ct|count|egg|eggs|unit|units|clove|cloves|piece|pieces|head|bunch)\b/.test(unit)) {
    return { amount: Number.isFinite(amount) ? amount : 0, unitKind: 'count' };
  }
  return { amount: Number.isFinite(amount) ? amount : 0, unitKind: 'unknown' };
}

export function isPantryItemFresh(item: FoodItem, today?: string): boolean {
  if (!item.name || !item.name.trim()) return false;
  if (typeof item.daysLeft === 'number' && item.daysLeft < 0) return false;
  if (item.expiryDate && today && item.expiryDate < today) return false;
  return true;
}

function tierRank(tier: SubstitutionTier): number {
  if (tier === 'equivalent') return 0;
  if (tier === 'approximate') return 1;
  return 2;
}

function wordBoundaryMatch(haystack: string, needle: string): boolean {
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`).test(haystack);
}

function aliasMatches(itemName: string, aliases: string[]): boolean {
  const norm = normalizeText(itemName);
  return aliases.some((alias) => {
    const a = normalizeText(alias);
    return norm === a || wordBoundaryMatch(norm, a) || wordBoundaryMatch(a, norm);
  });
}

export function getSubstitutionsForRecipe(params: {
  householdId: string | null | undefined;
  requestHouseholdId?: string | null | undefined;
  missingIngredients: ReadonlyArray<string>;
  inventory: ReadonlyArray<FoodItem>;
  today?: string;
}): IngredientSubstitutionGroup[] {
  const { householdId, requestHouseholdId, missingIngredients, inventory, today } = params;
  if (!householdId) return [];
  if (requestHouseholdId && requestHouseholdId !== householdId) return [];

  return missingIngredients.map((ingredient) => {
    const normTarget = normalizeText(ingredient);
    const matchingRules = REVIEWED_SUBSTITUTIONS.filter((rule) =>
      rule.targetAliases.some(
        (alias) => normTarget === alias || wordBoundaryMatch(normTarget, alias)
      )
    );

    if (matchingRules.length === 0) {
      return {
        ingredient,
        hasDocumentedOptions: false,
        candidates: [],
      };
    }

    const candidates: SubstitutionCandidate[] = [];
    const seen = new Set<string>();

    for (const rule of matchingRules) {
      for (const item of inventory) {
        if (!aliasMatches(item.name, rule.substituteAliases)) continue;
        const key = `${normTarget}::${item.id}::${rule.tier}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const parsed = parsePantryQuantity(item.quantity);
        let unavailableReason: UnavailableReason | null = null;
        if (rule.tier === 'not_recommended') {
          unavailableReason = 'not_recommended';
        } else if (!isPantryItemFresh(item, today)) {
          unavailableReason = 'expired';
        } else if (
          rule.expectedUnitKind &&
          parsed.unitKind !== 'unknown' &&
          parsed.unitKind !== rule.expectedUnitKind
        ) {
          unavailableReason = 'incompatible_unit';
        } else if (parsed.amount <= 0 || parsed.amount < (rule.minAmount ?? 0.01)) {
          unavailableReason = 'insufficient_stock';
        }

        candidates.push({
          key,
          missingIngredient: ingredient,
          pantryItemId: item.id,
          pantryItemName: item.name,
          storageZone: item.storageZone || 'pantry',
          quantity: item.quantity,
          daysLeft: item.daysLeft,
          tier: rule.tier,
          ratioNote: rule.ratioNote,
          whyItWorks: rule.whyItWorks,
          limitations: rule.limitations,
          sourceNote: rule.sourceNote,
          available: unavailableReason === null,
          unavailableReason,
        });
      }
    }

    candidates.sort((a, b) => {
      if (a.available !== b.available) return a.available ? -1 : 1;
      const tierDiff = tierRank(a.tier) - tierRank(b.tier);
      if (tierDiff !== 0) return tierDiff;
      return b.daysLeft - a.daysLeft;
    });

    return {
      ingredient,
      hasDocumentedOptions: true,
      candidates,
    };
  });
}

export function confirmSubstitution(
  current: Record<string, ConfirmedSubstitution>,
  candidate: SubstitutionCandidate
): Record<string, ConfirmedSubstitution> {
  if (!candidate.available || candidate.tier === 'not_recommended') {
    return current;
  }
  const key = normalizeText(candidate.missingIngredient);
  return {
    ...current,
    [key]: {
      missingIngredient: candidate.missingIngredient,
      pantryItemId: candidate.pantryItemId,
      pantryItemName: candidate.pantryItemName,
      tier: candidate.tier,
      ratioNote: candidate.ratioNote,
    },
  };
}

export function revertSubstitution(
  current: Record<string, ConfirmedSubstitution>,
  ingredient: string
): Record<string, ConfirmedSubstitution> {
  const key = normalizeText(ingredient);
  if (!(key in current)) return current;
  const next = { ...current };
  delete next[key];
  return next;
}

export function computeRecipeWithSubstitutions(
  uses: ReadonlyArray<string>,
  inventoryItemNames: Set<string>,
  confirmedMap: Record<string, ConfirmedSubstitution>
): {
  missingIngredients: string[];
  match: number;
  substitutedCount: number;
} {
  const missingIngredients: string[] = [];
  let substitutedCount = 0;

  for (const ingredient of uses) {
    const key = normalizeText(ingredient);
    if (inventoryItemNames.has(key)) continue;
    if (confirmedMap[key]) {
      substitutedCount += 1;
      continue;
    }
    missingIngredients.push(ingredient);
  }

  const have = uses.length - missingIngredients.length;
  const match = Math.round((have / Math.max(1, uses.length)) * 100);
  return { missingIngredients, match, substitutedCount };
}
