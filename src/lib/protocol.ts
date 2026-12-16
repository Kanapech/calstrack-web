// The sync wire protocol between CalsTrack (Flutter) and this web app.
//
// Every synced record lives in the user's Supabase project as one row of
// `sync_records` (schema: supabase/sync_records.sql in the CalsTrack repo).
// `record_key` is "<kind>:<id>"; `payload` is the record's DBO `toJson()`
// verbatim — except `goals`, a versioned projection of the profile's goal
// fields (see GoalsPayload). The interfaces below mirror those JSON shapes
// field for field — changing one side without the other breaks sync for
// everyone.

export type IntakeType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export const INTAKE_TYPES: IntakeType[] = [
  'breakfast',
  'lunch',
  'dinner',
  'snack',
];

/** Display labels for the intake types, in the order the app lists them. */
export const INTAKE_LABELS: Record<IntakeType, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snack',
};

export type MealSource = 'unknown' | 'custom' | 'off' | 'fdc' | 'recipe';

/** The meal sources, for validating what comes off the wire. */
export const MEAL_SOURCES: readonly MealSource[] = [
  'unknown',
  'custom',
  'off',
  'fdc',
  'recipe',
];

export type PhysicalActivityType =
  | 'bicycling'
  | 'conditioningExercise'
  | 'dancing'
  | 'running'
  | 'sport'
  | 'waterActivities'
  | 'winterActivities';

/** The activity types, for validating what comes off the wire. */
export const ACTIVITY_TYPES: readonly PhysicalActivityType[] = [
  'bicycling',
  'conditioningExercise',
  'dancing',
  'running',
  'sport',
  'waterActivities',
  'winterActivities',
];

/** The 24 nutrient fields tracked per 100 g/ml. Null = never reported. */
export interface MealNutriments {
  energyKcal100: number | null;
  carbohydrates100: number | null;
  fat100: number | null;
  proteins100: number | null;
  sugars100: number | null;
  saturatedFat100: number | null;
  fiber100: number | null;
  monounsaturatedFat100: number | null;
  polyunsaturatedFat100: number | null;
  transFat100: number | null;
  cholesterol100: number | null;
  sodium100: number | null;
  potassium100: number | null;
  magnesium100: number | null;
  calcium100: number | null;
  iron100: number | null;
  zinc100: number | null;
  phosphorus100: number | null;
  vitaminA100: number | null;
  vitaminC100: number | null;
  vitaminD100: number | null;
  vitaminB6100: number | null;
  vitaminB12100: number | null;
  niacin100: number | null;
}

export const NUTRIENT_KEYS = [
  'energyKcal100',
  'carbohydrates100',
  'fat100',
  'proteins100',
  'sugars100',
  'saturatedFat100',
  'fiber100',
  'monounsaturatedFat100',
  'polyunsaturatedFat100',
  'transFat100',
  'cholesterol100',
  'sodium100',
  'potassium100',
  'magnesium100',
  'calcium100',
  'iron100',
  'zinc100',
  'phosphorus100',
  'vitaminA100',
  'vitaminC100',
  'vitaminD100',
  'vitaminB6100',
  'vitaminB12100',
  'niacin100',
] as const satisfies readonly (keyof MealNutriments)[];

export interface Meal {
  code: string | null;
  name: string | null;
  brands: string | null;
  thumbnailImageUrl: string | null;
  mainImageUrl: string | null;
  url: string | null;
  mealQuantity: string | null;
  mealUnit: string | null;
  servingQuantity: number | null;
  servingUnit: string | null;
  servingSize: string | null;
  nutriments: MealNutriments;
  source: MealSource;
  localImagePath: string | null;
  detailed: boolean | null;
  backendSource: string | null;
  machineTranslatedName: boolean | null;
  dataVersion: number | null;
}

export interface IntakePayload {
  id: string;
  unit: string;
  /**
   * Amount in base units (g or ml). The app multiplies it straight against
   * the per-100 nutrient values without converting, so this is never an
   * oz/serving count — write base units here, whatever the label says.
   */
  amount: number;
  type: IntakeType;
  meal: Meal;
  /**
   * Local-time ISO string without a timezone suffix, the way Dart's
   * DateTime.toIso8601String() renders it. Use toLocalIso()/payloadDay()
   * rather than Date.toISOString(), which would shift the day in UTC.
   */
  dateTime: string;
}

export interface PhysicalActivity {
  code: string;
  specificActivity: string;
  description: string;
  mets: number;
  tags: string[];
  type: PhysicalActivityType;
}

export interface ActivityPayload {
  id: string;
  /** Minutes. */
  duration: number;
  burnedKcal: number;
  /** Local-time ISO, Dart-style (see IntakePayload.dateTime). */
  date: string;
  physicalActivityDBO: PhysicalActivity;
  /** Source of truth for Custom (code 99999) activities; burnedKcal mirrors it. */
  userKcal: number | null;
  externalId: string | null;
  sourceReportedKcal: number | null;
  /** Name of the app that wrote an imported workout's record, normalized to
   * a display name at import time on the phone (HealthKit's source name, or
   * Health Connect's package name mapped to its app name). Provenance only —
   * shown beside the session's time range on the row, never used for
   * matching. Null on manually logged activities and for imports that
   * predate the field. */
  sourceAppName: string | null;
}

export interface WeightPayload {
  /** Local-time ISO; its yyyy-MM-dd half must equal the record key's date. */
  date: string;
  weightKg: number;
  note: string | null;
}

export interface RecipeIngredientPayload {
  snapshotMeal: Meal;
  amount: number;
  unit: string;
  convertedAmountG: number;
}

export interface RecipePayload {
  id: string;
  name: string;
  description: string | null;
  ingredients: RecipeIngredientPayload[];
  totalWeightG: number;
  aggregatedNutrimentsPer100: MealNutriments;
  createdAt: string;
  updatedAt: string;
  servingsCount: number | null;
  tags: string[] | null;
  /** Always null on the wire — recipe photos stay on the phone (v1). */
  imagePath: null;
}

export type EntityKind = 'intake' | 'activity' | 'weight' | 'recipe' | 'goals';

export const ENTITY_KINDS: EntityKind[] = [
  'intake',
  'activity',
  'weight',
  'recipe',
  'goals',
];

export type WeightGoal = 'loseWeight' | 'maintainWeight' | 'gainWeight';

export const WEIGHT_GOALS: WeightGoal[] = [
  'loseWeight',
  'maintainWeight',
  'gainWeight',
];

/** Display labels for the weight goals. */
export const WEIGHT_GOAL_LABELS: Record<WeightGoal, string> = {
  loseWeight: 'Lose weight',
  maintainWeight: 'Maintain weight',
  gainWeight: 'Gain weight',
};

/** The wire version of the goals payload. Bump only for a change an older
 * build would misread; both sides skip payloads of a version they do not
 * know instead of failing. */
export const GOALS_PAYLOAD_VERSION = 1;

/** The profile's goals as one record, keyed `goals:<profileId>` — the
 * profile's id is minted by the phone, and this app never creates a goals
 * row of its own; it edits the row the phone pushed. A projection, not a
 * DBO dump: the phone's weight-goal fields plus its per-profile config goal
 * fields — the same fields `goal_settings.json` exports, under the same
 * names. Identity data (birthday, gender, height, PAL) never rides on it.
 * A null goal field means "the app's default". */
export interface GoalsPayload {
  version: number;
  weightGoal: WeightGoal;
  /** Signed kg per week; null = none set. */
  weeklyWeightGoalKg: number | null;
  /** null = no target set. */
  targetWeightKg: number | null;
  caloriesTaperEnabled: boolean;
  /** Config goal settings; null = the app default. */
  kcalAdjustment: number | null;
  /** Fractions 0..1 that add up to 1 — the split is all three or none. */
  carbGoalPct: number | null;
  proteinGoalPct: number | null;
  fatGoalPct: number | null;
  /** Per-meal kcal shares under the breakfast/lunch/dinner/snack keys,
   * whole percentages 0..100 adding up to ~100; null = the app default. */
  mealKcalSharesPct: Record<string, number> | null;
  dailyWaterGoalMl: number | null;
  /** The phone's computed daily kcal goal at push time — a derived
   * display snapshot, so this side can show the goal without the identity
   * inputs (height, birthday, gender, activity level) it needs, and which
   * never ride on the wire. The phone re-derives its own on every scan and
   * ignores this field when applying a row; null = none computed. */
  kcalGoal: number | null;
}

/** One `sync_records` row as the API returns it. */
export interface SyncRow {
  record_key: string;
  payload: unknown;
  updated_at: string;
  deleted_at: string | null;
}

/** Reserved code for the app's generic "log kcal directly" activity. */
export const CUSTOM_ACTIVITY_CODE = '99999';

export function recordKey(kind: EntityKind, id: string): string {
  return `${kind}:${id}`;
}

/**
 * Fresh record id, UUID v4 shape — the same id space the app's
 * IdGenerator produces. Only ever used for records this app creates;
 * edits keep the id of the record they came from.
 */
export function newRecordId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/** Splits a server record_key; null for kinds this build does not know. */
export function parseRecordKey(
  key: string,
): { kind: EntityKind; id: string } | null {
  const at = key.indexOf(':');
  if (at <= 0) return null;
  const kind = key.slice(0, at);
  const id = key.slice(at + 1);
  if (!id || !ENTITY_KINDS.includes(kind as EntityKind)) return null;
  return { kind: kind as EntityKind, id };
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/**
 * Dart-style local ISO timestamp: `yyyy-MM-ddTHH:mm:ss.SSS`, no timezone
 * suffix. The app's DBOs render their DateTimes exactly this way, and its
 * parsers read them back as local time — Date.toISOString() would not match.
 */
export function toLocalIso(d: Date): string {
  return (
    `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `.${pad(d.getMilliseconds(), 3)}`
  );
}

/** yyyy-MM-dd of a Date in the browser's local time. */
export function localDayKey(d: Date): string {
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The day half of a Dart-style ISO timestamp, for diary grouping. */
export function payloadDay(iso: string): string {
  return iso.slice(0, 10);
}

/**
 * The moment a date + time pair (yyyy-MM-dd and HH:mm, the pickers' values)
 * names in the browser's local time — exactly what the Dart-style wire
 * timestamps expect — or null when the pair does not make sense.
 */
export function parseLocalDateTime(date: string, time: string): Date | null {
  const d = new Date(`${date}T${time}:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function emptyNutriments(): MealNutriments {
  const out = {} as Record<(typeof NUTRIENT_KEYS)[number], null>;
  for (const k of NUTRIENT_KEYS) out[k] = null;
  return out as MealNutriments;
}

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Coerce a wire value (possibly missing fields) into a full MealNutriments. */
export function normalizeNutriments(raw: unknown): MealNutriments {
  const src = (raw ?? {}) as Record<string, unknown>;
  const out = emptyNutriments();
  for (const k of NUTRIENT_KEYS) out[k] = numOrNull(src[k]);
  return out;
}

/** Display name for a meal snapshot; the app falls back the same way. */
export function mealName(meal: Meal): string {
  return meal.name?.trim() || meal.brands?.trim() || 'Unnamed food';
}

/**
 * Display name for an activity. Compendium rows carry their human name in
 * `specificActivity`; Custom (99999) entries carry the user's label there,
 * or the sentinel 'custom' when logged without one.
 */
export function activityLabel(activity: ActivityPayload): string {
  const pa = activity.physicalActivityDBO;
  const name = pa.specificActivity?.trim();
  if (pa.code === CUSTOM_ACTIVITY_CODE) {
    return name && name !== 'custom' ? name : 'Custom activity';
  }
  return name || `Activity ${pa.code}`;
}