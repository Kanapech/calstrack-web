import {
  emptyNutriments,
  mealName,
  type IntakePayload,
  type Meal,
} from './protocol';
import { resolveFoodEmoji } from './foodEmoji';

/** Identity for deduping meal snapshots: barcode when there is one, else name. */
export function mealDedupeKey(meal: Meal): string {
  return (meal.code ?? meal.name ?? meal.brands ?? '').trim().toLowerCase();
}

/** How often, and how recently, the user has logged a food — the "My food"
 * list's sort keys and the picker's prefill source. */
export interface MealUsage {
  /** Intakes logged for this food, across all days. */
  count: number;
  /** The most recent intake's moment, Dart-style ISO. */
  last: string;
  /** That intake's amount, in base units. */
  amount: number;
  /** That intake's unit label. */
  unit: string;
}

/** Per-food usage off the intake records: one entry per dedupe key, counted
 * over every intake, carrying the moment, amount and unit of the most
 * recent. Dart-style ISO timestamps sort lexicographically, so "most
 * recent" is a plain string comparison. */
export function collectMealUsage(
  intakes: Iterable<IntakePayload>,
): Map<string, MealUsage> {
  const map = new Map<string, MealUsage>();
  for (const i of intakes) {
    const key = mealDedupeKey(i.meal);
    if (!key) continue;
    const cur = map.get(key);
    if (cur) {
      cur.count += 1;
      if (i.dateTime > cur.last) {
        cur.last = i.dateTime;
        cur.amount = i.amount;
        cur.unit = i.unit;
      }
    } else {
      map.set(key, {
        count: 1,
        last: i.dateTime,
        amount: i.amount,
        unit: i.unit,
      });
    }
  }
  return map;
}

/**
 * Where a meal's picture comes from, the one rule every picture slot
 * follows: its thumbnail when it carries one, else its main image;
 * photo-less backend foods (FDC/BLS ship no images) fall back to the
 * head-noun emoji — mirroring the phone app's MealItemCard fallback.
 */
export function mealPicture(meal: Meal): {
  /** The image URL to show, or null when the meal has none. */
  src: string | null;
  /** The emoji placeholder for photo-less backend foods, else null. */
  emoji: string | null;
} {
  const src = meal.thumbnailImageUrl ?? meal.mainImageUrl;
  const emoji =
    !src && meal.source === 'fdc' ? resolveFoodEmoji(mealName(meal)) : null;
  return { src, emoji };
}

/**
 * The unit label a meal's own unit suggests: the meal's unit when it is one
 * the caller offers, else grams. Drinks carry ml, solids g — the meal's unit
 * already says which; this only narrows it to the caller's choices (the
 * intake editor offers g / ml / g/ml, the recipe editor every unit the app's
 * converter understands) and falls back to 'g'.
 */
export function suggestedUnit(
  meal: Meal | null | undefined,
  allowed: readonly string[],
): string {
  const u = meal?.mealUnit;
  return u != null && allowed.includes(u) ? u : 'g';
}

function nutrientScore(meal: Meal): number {
  return Object.values(meal.nutriments).filter((v) => v != null).length;
}

/**
 * Every distinct meal snapshot seen across intakes and recipe ingredients —
 * these are the user's own foods, the picker's "My food" section, searched
 * locally; remote sources (the Supabase food databases and Open Food Facts,
 * see lib/foodSearch.ts) are searched alongside them. When two snapshots
 * share a key, the one carrying more nutrient data wins.
 *
 * With usage, the list sorts by how much the food is actually eaten: most
 * logged first, then most recent, then name — a recipe-only food (no intake
 * ever) carries no usage and sinks below the logged ones, alphabetical among
 * themselves. Without it, the list is alphabetical.
 */
export function collectKnownMeals(
  meals: Iterable<Meal>,
  usage?: Map<string, MealUsage>,
): Meal[] {
  const byKey = new Map<string, Meal>();
  for (const meal of meals) {
    const key = mealDedupeKey(meal);
    if (!key) continue;
    const existing = byKey.get(key);
    if (!existing || nutrientScore(meal) > nutrientScore(existing)) {
      byKey.set(key, meal);
    }
  }
  const list = [...byKey.values()];
  if (!usage) {
    return list.sort((a, b) => mealName(a).localeCompare(mealName(b)));
  }
  const use = (m: Meal) => usage.get(mealDedupeKey(m));
  return list.sort((a, b) => {
    const ua = use(a);
    const ub = use(b);
    const ca = ua?.count ?? 0;
    const cb = ub?.count ?? 0;
    if (ca !== cb) return cb - ca;
    const la = ua?.last ?? '';
    const lb = ub?.last ?? '';
    if (la !== lb) return lb.localeCompare(la);
    return mealName(a).localeCompare(mealName(b));
  });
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