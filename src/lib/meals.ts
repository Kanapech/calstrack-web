import { emptyNutriments, mealName, type Meal } from './protocol';

/** Identity for deduping meal snapshots: barcode when there is one, else name. */
export function mealDedupeKey(meal: Meal): string {
  return (meal.code ?? meal.name ?? meal.brands ?? '').trim().toLowerCase();
}

function nutrientScore(meal: Meal): number {
  return Object.values(meal.nutriments).filter((v) => v != null).length;
}

/**
 * Every distinct meal snapshot seen across intakes and recipe ingredients,
 * sorted by display name. These are the user's own foods — the picker's
 * "Your foods" section, searched locally; remote sources (the Supabase food
 * databases and Open Food Facts, see lib/foodSearch.ts) are searched
 * alongside them. When two snapshots share a key, the one carrying more
 * nutrient data wins.
 */
export function collectKnownMeals(meals: Iterable<Meal>): Meal[] {
  const byKey = new Map<string, Meal>();
  for (const meal of meals) {
    const key = mealDedupeKey(meal);
    if (!key) continue;
    const existing = byKey.get(key);
    if (!existing || nutrientScore(meal) > nutrientScore(existing)) {
      byKey.set(key, meal);
    }
  }
  return [...byKey.values()].sort((a, b) =>
    mealName(a).localeCompare(mealName(b)),
  );
}

export interface ManualMealInput {
  name: string;
  brands?: string | null;
  /** Energy per 100 g — the only required nutrient. */
  kcal100: number;
  carbs100?: number | null;
  fat100?: number | null;
  protein100?: number | null;
  /** Optional serving weight in grams, so "serving" units can scale. */
  servingQuantity?: number | null;
}

/**
 * Builds a MealDBO-shaped snapshot for a food typed in by hand. Mirrors
 * what the app writes for custom meals: source `custom`, no barcode,
 * metrics in grams.
 */
export function manualMeal(input: ManualMealInput): Meal {
  const servingQuantity = input.servingQuantity ?? null;
  return {
    code: null,
    name: input.name.trim(),
    brands: input.brands?.trim() || null,
    thumbnailImageUrl: null,
    mainImageUrl: null,
    url: null,
    mealQuantity: null,
    mealUnit: 'g',
    servingQuantity,
    servingUnit: servingQuantity != null ? 'g' : null,
    servingSize: servingQuantity != null ? String(servingQuantity) : null,
    nutriments: {
      ...emptyNutriments(),
      energyKcal100: input.kcal100,
      carbohydrates100: input.carbs100 ?? 0,
      fat100: input.fat100 ?? 0,
      proteins100: input.protein100 ?? 0,
    },
    source: 'custom',
    localImagePath: null,
    detailed: null,
    backendSource: null,
    machineTranslatedName: null,
    // The app stamps every meal it writes with the current data version
    // (MealDBO.currentDataVersion = 1): micronutrients in app units. Custom
    // rows are never rewritten by the phone's OFF-micronutrient repair, but
    // stamping keeps web-created rows consistent with app-created ones.
    dataVersion: 1,
  };
}