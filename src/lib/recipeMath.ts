import {
  NUTRIENT_KEYS,
  emptyNutriments,
  type MealNutriments,
} from './protocol';

/**
 * Mirrors the app's ComputeRecipeNutritionUseCase + UnitCalc so recipe
 * payloads written from the web carry exactly the numbers the phone would
 * have computed for the same ingredients.
 */

/**
 * Gram-equivalent of `amount` in `unit`. Returns null when the unit cannot
 * be converted (an unknown unit, or "serving" on a food with no serving
 * weight) — the same contract as the app's convertAmountToGrams.
 */
export function convertAmountToGrams(
  amount: number,
  unit: string,
  servingQuantityG: number | null | undefined,
): number | null {
  switch (unit) {
    case 'g':
    case 'gml':
    case 'g/ml':
      return amount;
    case 'ml':
      return amount;
    case 'l':
      return amount * 1000;
    case 'cl':
      return amount * 10;
    case 'dl':
      return amount * 100;
    case 'kg':
      return amount * 1000;
    case 'mg':
      return amount / 1000;
    case 'oz':
      return amount * 28.3495;
    case 'fl oz':
    case 'fl.oz':
      return amount * 29.5735;
    case 'serving':
      if (servingQuantityG == null || servingQuantityG <= 0) return null;
      return amount * servingQuantityG;
    default:
      return null;
  }
}

export interface RecipeMathIngredient {
  nutriments: MealNutriments;
  convertedAmountG: number;
}

export interface RecipeMathResult {
  totalWeightG: number;
  per100: MealNutriments;
}

/**
 * Single sweep over the ingredients, identical to the app's accumulator:
 * sum (value100 ?? 0) × convertedAmountG / 100 per field, and a field
 * stays null when *no* ingredient carried a value for it — that is what
 * keeps unknown micros hidden instead of showing a misleading zero.
 */
export function computeRecipeNutrition(
  ingredients: RecipeMathIngredient[],
): RecipeMathResult {
  if (ingredients.length === 0) {
    return { totalWeightG: 0, per100: emptyNutriments() };
  }

  const totalWeightG = ingredients.reduce(
    (sum, i) => sum + i.convertedAmountG,
    0,
  );
  if (totalWeightG <= 0) {
    return { totalWeightG: 0, per100: emptyNutriments() };
  }

  const sums = {} as Record<(typeof NUTRIENT_KEYS)[number], number>;
  const seen = {} as Record<(typeof NUTRIENT_KEYS)[number], boolean>;
  for (const k of NUTRIENT_KEYS) {
    sums[k] = 0;
    seen[k] = false;
  }

  for (const ing of ingredients) {
    const ratio = ing.convertedAmountG / 100;
    for (const k of NUTRIENT_KEYS) {
      const v = ing.nutriments[k];
      if (v != null) {
        seen[k] = true;
        sums[k] += v * ratio;
      }
    }
  }

  const per100 = emptyNutriments();
  for (const k of NUTRIENT_KEYS) {
    per100[k] = seen[k] ? (sums[k] * 100) / totalWeightG : null;
  }
  return { totalWeightG, per100 };
}