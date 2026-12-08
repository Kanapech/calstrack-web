// Remote food search for the meal picker: the Supabase multi-source food
// backend (the same `search_food_summary` RPC the phone app searches) plus
// Open Food Facts' public search, with product images.
//
// Both sources are optional and independent — a project without the food
// backend, or an OFF outage, must degrade to local-only search rather than
// break the picker, so callers handle each source's failure on its own.
//
// English only: no food_translation RPC, no per-locale OFF name fields.
// Base units only: results carry a default g/ml unit, never portions.

import type { SupabaseClient } from '@supabase/supabase-js';
import { emptyNutriments, type Meal, type MealNutriments } from './protocol';

/** Candidate rows fetched per search; the display trims further. */
const CANDIDATE_POOL = 100;
/** How many results each remote section shows. */
const DISPLAY_LIMIT = 25;

/** Compact per-source labels for the result chips, keyed by food_source.code. */
export const FOOD_SOURCE_SHORT_NAMES: Record<string, string> = {
  fdc_foundation: 'FDC Foundation',
  fdc_sr_legacy: 'FDC SR Legacy',
  fdc_survey: 'FDC Survey',
  fdc_branded: 'FDC Branded',
  bls: 'BLS',
  indb: 'INDB',
  tbca: 'TBCA',
  ciqual: 'CIQUAL',
  fineli: 'Fineli',
  frida: 'DTU FCDB',
  mvt: 'Matvaretabellen',
  slv: 'Livsmedelsverket',
};

/** USDA FDC sources — only these have a public detail page to link to. */
const FDC_SOURCE_PREFIX = 'fdc';
const FDC_DETAIL_URL =
  'https://fdc.nal.usda.gov/fdc-app.html#/food-details/';

// ------------------------------------------------------- Supabase backend --

/** The `food_summary` nutrient columns, in the wire's camelCase order. */
const SP_NUTRIENT_COLUMNS: Record<keyof MealNutriments, string> = {
  energyKcal100: 'energy_kcal_100',
  carbohydrates100: 'carbohydrates_100',
  fat100: 'fat_100',
  proteins100: 'proteins_100',
  sugars100: 'sugars_100',
  saturatedFat100: 'saturated_fat_100',
  fiber100: 'fiber_100',
  monounsaturatedFat100: 'monounsaturated_fat_100',
  polyunsaturatedFat100: 'polyunsaturated_fat_100',
  transFat100: 'trans_fat_100',
  cholesterol100: 'cholesterol_100',
  sodium100: 'sodium_100',
  potassium100: 'potassium_100',
  magnesium100: 'magnesium_100',
  calcium100: 'calcium_100',
  iron100: 'iron_100',
  zinc100: 'zinc_100',
  phosphorus100: 'phosphorus_100',
  vitaminA100: 'vitamin_a_100',
  vitaminC100: 'vitamin_c_100',
  vitaminD100: 'vitamin_d_100',
  vitaminB6100: 'vitamin_b6_100',
  vitaminB12100: 'vitamin_b12_100',
  niacin100: 'niacin_100',
};

/** One `food_summary` row as the search RPC returns it; every column is
 * optional — a backend that predates a column simply doesn't send it. */
interface SpFoodRow {
  food_id?: number | string | null;
  source?: string | null;
  source_code?: string | null;
  name?: string | null;
  short_title?: string | null;
  brands?: string | null;
  serving_quantity?: number | null;
  serving_unit?: string | null;
  serving_size?: string | null;
  serving_gram_weight?: number | null;
  thumbnail_url?: string | null;
  main_image_url?: string | null;
  [column: string]: unknown;
}

const BLS_BEVERAGE_GROUPS = new Set(['N', 'P']);

/**
 * Default entry unit for a backend food. The nutrient basis is per 100 g
 * everywhere, but beverages are naturally measured in millilitres: BLS
 * encodes its food group in the first letter of the source code, and
 * groups N (alkoholfreie Getränke) and P (alkoholische Getränke) are
 * drinks. Everything else defaults to grams.
 */
function spDefaultUnit(row: SpFoodRow): string {
  const code = row.source_code;
  if (
    row.source === 'bls' &&
    code &&
    BLS_BEVERAGE_GROUPS.has(code[0].toUpperCase())
  ) {
    return 'ml';
  }
  return 'g';
}

/** Matches an explicit weight/volume figure ("38 g", "240ml") so labels
 * that already state one don't get a second appended. */
const CONTAINS_WEIGHT_FIGURE = /\d\s*(g|kg|ml|l|oz)\b/i;

const SOLID_UNITS = new Set(['kg', 'g', 'mg', 'µg', 'oz']);
const LIQUID_UNITS = new Set(['ml', 'l', 'dl', 'cl', 'fl oz', 'fl.oz']);

/** 38 → "38", 1.5 → "1.5" (JS renders whole doubles without a decimal). */
function formatAmount(value: number): string {
  return String(value);
}

/**
 * Human-readable default-serving label in the style of the FDC website
 * ("1 slice (38 g)", "1 cup, sliced (240 g)"), falling back to the serving
 * weight in grams when the portion has no description at all.
 */
function spServingLabel(row: SpFoodRow): string | null {
  const gramWeight = row.serving_gram_weight ?? null;

  const description = row.serving_size?.trim() || null;
  if (description) {
    // Backend-provided household measure ("1 slice", "1 cup, sliced").
    // Append the portion's weight unless the text already states one.
    if (gramWeight != null && !CONTAINS_WEIGHT_FIGURE.test(description)) {
      return `${description} (${formatAmount(gramWeight)} g)`;
    }
    return description;
  }

  const quantity = row.serving_quantity ?? null;
  // FDC's measure_unit 9999 is literally named 'undetermined'. The
  // food_summary view maps it to 'portion' since schema v2.1; keep the
  // same mapping here for backends that haven't refreshed the view yet.
  const unit =
    row.serving_unit === 'undetermined' ? 'portion' : row.serving_unit ?? null;
  if (quantity != null && unit) {
    const label = `${formatAmount(quantity)} ${unit}`;
    // A count-based unit ("1 portion", "2 slices") says nothing about how
    // much food that actually is — append the portion's weight. Weight or
    // volume units already do.
    const isWeightOrVolume = SOLID_UNITS.has(unit) || LIQUID_UNITS.has(unit);
    if (!isWeightOrVolume && gramWeight != null) {
      return `${label} (${formatAmount(gramWeight)} g)`;
    }
    return label;
  }
  if (gramWeight != null) return `${formatAmount(gramWeight)} g`;
  return null;
}

function spNutriments(row: SpFoodRow): MealNutriments {
  const out = emptyNutriments();
  // The view already pivots into the app's units (kcal / g / mg / µg), so
  // this is a straight column-for-field copy — no conversions.
  for (const key of Object.keys(SP_NUTRIENT_COLUMNS) as (keyof MealNutriments)[]) {
    const v = row[SP_NUTRIENT_COLUMNS[key]];
    out[key] = typeof v === 'number' && Number.isFinite(v) ? v : null;
  }
  return out;
}

function spFoodToMeal(row: SpFoodRow): Meal {
  const unit = spDefaultUnit(row);
  const sourceCode = row.source_code?.trim() || '';
  const isFdc = (row.source ?? '').startsWith(FDC_SOURCE_PREFIX);
  return {
    code: row.food_id != null ? String(row.food_id) : null,
    name: row.name?.trim() || row.short_title?.trim() || null,
    brands: row.brands?.trim() || null,
    thumbnailImageUrl: row.thumbnail_url?.trim() || null,
    mainImageUrl: row.main_image_url?.trim() || null,
    // Only USDA FDC foods have a public detail page to link to; foods from
    // the other backend sources (BLS, INDB, TBCA...) link nowhere.
    url: isFdc && sourceCode ? `${FDC_DETAIL_URL}${sourceCode}/nutrients` : null,
    mealQuantity: null,
    mealUnit: unit,
    servingQuantity: row.serving_gram_weight ?? null,
    servingUnit: unit,
    servingSize: spServingLabel(row),
    nutriments: spNutriments(row),
    // All Supabase backend foods keep the `fdc` source tag, exactly as the
    // phone app stores them: it means "reference food database" as opposed
    // to OFF/custom, and the true origin rides along in backendSource.
    source: 'fdc',
    localImagePath: null,
    detailed: false,
    backendSource: row.source?.trim() || null,
    machineTranslatedName: false,
    // Micronutrients already arrive in the app's units; stamp the version
    // the phone's OFF-micronutrient repair checks so sync never touches
    // these rows.
    dataVersion: 1,
  };
}

/** True when the RPC answered "this function doesn't exist" — the project
 * has no food backend deployed. PostgREST signals that with code PGRST202
 * (older gateways: a 404 whose message names the function). */
function isMissingFunction(error: { message?: string; code?: string }): boolean {
  return (
    error.code === 'PGRST202' ||
    /could not find the function/i.test(error.message ?? '')
  );
}

/**
 * Searches the Supabase food databases through `search_food_summary` — the
 * same RPC the phone app uses, so the ordering (portion-first, title match,
 * shortest name first) is the backend's, kept as-is. Returns at most
 * DISPLAY_LIMIT meals, or throws so the caller can show a per-source error.
 */
export async function searchSupabaseFoods(
  client: SupabaseClient,
  term: string,
): Promise<Meal[]> {
  const { data, error } = await client.rpc('search_food_summary', {
    term,
    // No source filter — every database the project carries.
    sources: null,
    max_rows: CANDIDATE_POOL,
  });
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  const rows = (data ?? []) as SpFoodRow[];
  return rows
    .filter((r) => r.name?.trim() || r.short_title?.trim())
    .slice(0, DISPLAY_LIMIT)
    .map(spFoodToMeal);
}

/** Exposed for the picker: is this RPC failure "no backend deployed"? */
export function spSearchUnavailable(error: unknown): boolean {
  return isMissingFunction(
    typeof error === 'object' && error !== null
      ? (error as { message?: string; code?: string })
      : { message: String(error) },
  );
}

// ------------------------------------------------------- Open Food Facts --

// Text search runs against Open Food Facts' Elasticsearch-backed
// Search-a-licious service. It goes down independently of the rest of OFF
// (502s that can last a while), so the classic search API on the main host
// is the fallback — deprecated upstream but still maintained, returning the
// same product shape under `products` instead of `hits`.
const SAL_SEARCH_URL = 'https://search.openfoodfacts.org/search';
const LEGACY_SEARCH_URL = 'https://world.openfoodfacts.org/cgi/search.pl';

// Barcode lookups go to the v2 product endpoint on the main host — the same
// one the phone's scanner uses. It carries the full record (serving fields
// included), where Search-a-licious only indexes a thin projection.
const OFF_PRODUCT_URL = 'https://world.openfoodfacts.org/api/v2/product/';

// The same products on the public site, as pages humans read.
const OFF_SITE_PRODUCT_URL = 'https://world.openfoodfacts.org/product/';

// The fields the picker displays. English only, so no localized name
// fields; the serving_* fields are absent from Search-a-licious' index
// anyway (the legacy endpoint may still return them, and the mapping reads
// them when present).
const OFF_FIELDS = [
  'code',
  'brands',
  'product_name',
  'product_name_en',
  'url',
  'image_front_thumb_url',
  'image_front_url',
  'quantity',
  'serving_size',
  'serving_quantity',
  'serving_quantity_unit',
  'nutriments',
];

// After a Search-a-licious failure, skip it for this long and go straight
// to the legacy endpoint (the phone app's circuit-breaker window).
const SAL_COOLDOWN_MS = 5 * 60 * 1000;
let salDownUntil = 0;

/** One search hit. OFF values arrive as string, int or double — or null. */
interface OffHit {
  code?: unknown;
  product_name?: unknown;
  product_name_en?: unknown;
  brands?: unknown;
  url?: unknown;
  image_front_thumb_url?: unknown;
  image_front_url?: unknown;
  quantity?: unknown;
  serving_size?: unknown;
  serving_quantity?: unknown;
  serving_quantity_unit?: unknown;
  nutriments?: unknown;
}

/** OFF nutrients normalise every `<nutrient>_100g` field to grams; the app
 * carries each micronutrient in the unit it displays it in — milligrams for
 * the minerals and for cholesterol and vitamins C, B6 and niacin,
 * micrograms for vitamins A, D and B12. This table is that conversion,
 * field for field (the phone's `fromOffNutriments`). */
const OFF_NUTRIENT_FIELDS: ReadonlyArray<
  readonly [keyof MealNutriments, string, number]
> = [
  ['energyKcal100', 'energy-kcal_100g', 1],
  ['carbohydrates100', 'carbohydrates_100g', 1],
  ['fat100', 'fat_100g', 1],
  ['proteins100', 'proteins_100g', 1],
  ['sugars100', 'sugars_100g', 1],
  ['saturatedFat100', 'saturated-fat_100g', 1],
  ['fiber100', 'fiber_100g', 1],
  ['monounsaturatedFat100', 'monounsaturated-fat_100g', 1],
  ['polyunsaturatedFat100', 'polyunsaturated-fat_100g', 1],
  ['transFat100', 'trans-fat_100g', 1],
  ['cholesterol100', 'cholesterol_100g', 1000],
  ['sodium100', 'sodium_100g', 1000],
  ['potassium100', 'potassium_100g', 1000],
  ['magnesium100', 'magnesium_100g', 1000],
  ['calcium100', 'calcium_100g', 1000],
  ['iron100', 'iron_100g', 1000],
  ['zinc100', 'zinc_100g', 1000],
  ['phosphorus100', 'phosphorus_100g', 1000],
  ['vitaminA100', 'vitamin-a_100g', 1_000_000],
  ['vitaminC100', 'vitamin-c_100g', 1000],
  ['vitaminD100', 'vitamin-d_100g', 1_000_000],
  ['vitaminB6100', 'vitamin-b6_100g', 1000],
  ['vitaminB12100', 'vitamin-b12_100g', 1_000_000],
  // OFF calls niacin "vitamin PP" (the anti-pellagra vitamin).
  ['niacin100', 'vitamin-pp_100g', 1000],
];

/** OFF values can be string, int, double or null; only finite numbers pass. */
function toDoubleOrNull(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const text = v.trim();
    if (!text) return null;
    const n = Number(text);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function offNutriments(raw: unknown): MealNutriments {
  const out = emptyNutriments();
  const src =
    typeof raw === 'object' && raw !== null
      ? (raw as Record<string, unknown>)
      : null;
  if (!src) return out;
  for (const [key, field, factor] of OFF_NUTRIENT_FIELDS) {
    const grams = toDoubleOrNull(src[field]);
    out[key] = grams == null ? null : grams * factor;
  }
  return out;
}

/** Search-a-licious returns brands as a list, the classic API as a
 * comma-separated string; normalise both to one display string. */
function offBrands(raw: unknown): string | null {
  if (Array.isArray(raw)) {
    const parts = raw
      .map((e) => (typeof e === 'string' ? e.trim() : ''))
      .filter((e) => e.length > 0);
    return parts.length > 0 ? parts.join(', ') : null;
  }
  if (typeof raw === 'string') {
    const text = raw.trim();
    return text.length > 0 ? text : null;
  }
  return null;
}

/** Maps OFF's serving_quantity_unit to the app's g/ml entry units. Usually
 * already 'g' or 'ml'; the volume variants collapse to ml and anything
 * unrecognised returns null so the next fallback can try. */
function normalizeOffUnit(raw: unknown): string | null {
  const unit = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  switch (unit) {
    case 'g':
      return 'g';
    case 'ml':
    case 'cl':
    case 'dl':
    case 'l':
      return 'ml';
    default:
      return null;
  }
}

/** Unit can either be 100g or 100ml. Looks for a number immediately
 * followed by a recognised weight/volume unit token (e.g. "38 g" in
 * "1 slice (38 g)") rather than scanning the whole string for the letter
 * "l" — free-text serving descriptions like "1 slice", "1 roll", "1 bowl"
 * or "1 fillet" all contain an "l" and would otherwise be misclassified
 * as liquid. When several tokens are present the last one wins, as it's
 * usually the precise weight/volume. Falls back to "g" when no unit token
 * is found. */
function unitFromText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const matches = [
    ...raw.replace(/\d/g, '').matchAll(/\b(?:mg|kg|ml|cl|dl|l|g)\b/gi),
  ];
  const token =
    matches.length > 0 ? matches[matches.length - 1][0].toLowerCase() : null;
  return token === 'ml' || token === 'cl' || token === 'dl' || token === 'l'
    ? 'ml'
    : 'g';
}

/** Only http(s) URLs with a clean host are trusted as links. */
function safeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.host || url.host.includes('%')) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function strOrNull(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  return text.length > 0 ? text : null;
}

/** Maps one OFF product (search hit or v2 product record) to a Meal.
 * `detailed` marks records that carry the full product payload — barcode
 * lookups do, thin search hits don't — exactly as the phone stores them. */
function offHitToMeal(hit: OffHit, detailed = false): Meal | null {
  if (typeof hit !== 'object' || hit === null) return null;
  const name = strOrNull(hit.product_name_en) ?? strOrNull(hit.product_name);
  const code = strOrNull(hit.code);
  if (!name && !code) return null; // nothing to show or log

  // Unit precedence: OFF's normalised serving unit, then the unit parsed
  // from the serving_size text ("30 g"), then the package quantity string.
  // Serving data beats the package because it describes how the product is
  // actually consumed.
  const unit =
    normalizeOffUnit(hit.serving_quantity_unit) ??
    unitFromText(hit.serving_size) ??
    unitFromText(hit.quantity);

  return {
    code,
    name,
    brands: offBrands(hit.brands),
    thumbnailImageUrl: safeHttpUrl(hit.image_front_thumb_url),
    mainImageUrl: safeHttpUrl(hit.image_front_url),
    url: safeHttpUrl(hit.url),
    mealQuantity: null,
    mealUnit: unit,
    servingQuantity: toDoubleOrNull(hit.serving_quantity),
    servingUnit: unit,
    servingSize: strOrNull(hit.serving_size),
    nutriments: offNutriments(hit.nutriments),
    source: 'off',
    localImagePath: null,
    // Thin search results carry no extra data; barcode lookups return the
    // full v2 product record, so they are marked detailed like phone scans.
    detailed,
    backendSource: null,
    machineTranslatedName: false,
    // Stamp the version the phone's OFF-micronutrient repair acts on: rows
    // below 1 (null included) get their micronutrients rescaled, which
    // would double-apply the conversions OFF_NUTRIENT_FIELDS already did.
    dataVersion: 1,
  };
}

/**
 * The meal's page on the Open Food Facts site, when it has one: the URL OFF
 * shipped with the product, else one built from its barcode — the same
 * product the v2 API endpoint serves, for humans to read. Null for meals
 * that did not come from OFF (custom foods, backend reference foods) and
 * for OFF rows with neither a URL nor a barcode.
 */
export function offProductPageUrl(meal: Meal): string | null {
  if (meal.source !== 'off') return null;
  if (meal.url) return meal.url;
  const code = meal.code?.trim();
  return code ? `${OFF_SITE_PRODUCT_URL}${encodeURIComponent(code)}` : null;
}

/** Compact source label for picker result chips and the nutrition modal's
 * item header. */
export function sourceChipLabel(meal: Meal): string {
  if (meal.source === 'off') return 'Open Food Facts';
  if (meal.source === 'custom') return 'Custom food';
  if (meal.source === 'recipe') return 'Recipe';
  const backend = meal.backendSource;
  return (backend && FOOD_SOURCE_SHORT_NAMES[backend]) || backend || 'Food database';
}

async function fetchOffMatches(
  url: URL,
  signal: AbortSignal | undefined,
): Promise<Meal[]> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Open Food Facts search failed (HTTP ${res.status})`);
  const json = (await res.json()) as { hits?: unknown; products?: unknown };
  // Search-a-licious returns matches under `hits`; the classic API under
  // `products`. Accept both — one malformed hit is skipped, not fatal.
  const raw = Array.isArray(json.hits)
    ? json.hits
    : Array.isArray(json.products)
      ? json.products
      : [];
  return raw
    .map((hit) => offHitToMeal(hit as OffHit))
    .filter((m): m is Meal => m !== null)
    .slice(0, DISPLAY_LIMIT);
}

/**
 * Searches Open Food Facts for `term`. Tries Search-a-licious first and
 * falls back to the classic API when it is down; throws only when both
 * fail, so the caller can show a per-source error.
 */
export async function searchOpenFoodFacts(
  term: string,
  signal?: AbortSignal,
): Promise<Meal[]> {
  const salUrl = new URL(SAL_SEARCH_URL);
  salUrl.searchParams.set('q', term);
  salUrl.searchParams.set('fields', OFF_FIELDS.join(','));
  salUrl.searchParams.set('langs', 'en');
  salUrl.searchParams.set('page_size', String(CANDIDATE_POOL));
  salUrl.searchParams.set('page', '1');

  const legacyUrl = new URL(LEGACY_SEARCH_URL);
  legacyUrl.searchParams.set('search_terms', term);
  legacyUrl.searchParams.set('search_simple', '1');
  legacyUrl.searchParams.set('action', 'process');
  legacyUrl.searchParams.set('json', 'true');
  legacyUrl.searchParams.set('fields', OFF_FIELDS.join(','));
  legacyUrl.searchParams.set('page_size', String(CANDIDATE_POOL));
  legacyUrl.searchParams.set('page', '1');

  if (Date.now() < salDownUntil) return fetchOffMatches(legacyUrl, signal);

  try {
    const meals = await fetchOffMatches(salUrl, signal);
    salDownUntil = 0;
    return meals;
  } catch (e) {
    if (signal?.aborted) throw e;
    salDownUntil = Date.now() + SAL_COOLDOWN_MS;
    return fetchOffMatches(legacyUrl, signal);
  }
}

// ------------------------------------------------------------- barcodes --

/**
 * Barcode formats OFF carries: EAN-8, UPC-A, EAN-13 and GTIN-14 — the same
 * length set the phone's manual barcode entry accepts. The Mod-10 check
 * digit is deliberately not validated here: a miskeyed barcode should come
 * back as "not found" rather than silently fall through to a text search
 * that can only return noise.
 */
const BARCODE_LENGTHS = new Set([8, 12, 13, 14]);

/** True when the query is shaped like a product barcode. */
export function isBarcodeQuery(query: string): boolean {
  return /^\d+$/.test(query) && BARCODE_LENGTHS.has(query.length);
}

/**
 * Looks one product up by barcode on Open Food Facts' v2 product endpoint —
 * the same call the phone's scanner makes. Unknown or removed barcodes come
 * back as an empty list (OFF answers 200 with status 0, or a bare 404),
 * not an error; only a genuine transport/HTTP failure throws. The record is
 * the full product, so the meal is marked `detailed` like a phone scan.
 */
export async function searchOffByBarcode(
  code: string,
  signal?: AbortSignal,
): Promise<Meal[]> {
  const url = new URL(`${OFF_PRODUCT_URL}${encodeURIComponent(code)}`);
  url.searchParams.set('fields', OFF_FIELDS.join(','));
  url.searchParams.set('json', 'true');

  const res = await fetch(url, { signal });
  if (res.status === 404) return [];
  if (!res.ok) {
    throw new Error(`Open Food Facts lookup failed (HTTP ${res.status})`);
  }
  const json = (await res.json()) as { status?: number; product?: unknown };
  if (json.status === 0 || json.product == null) return [];
  const meal = offHitToMeal(json.product as OffHit, true);
  return meal ? [meal] : [];
}