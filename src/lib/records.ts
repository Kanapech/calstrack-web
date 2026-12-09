// Defensive decoding of `sync_records` payloads into typed records.
//
// Payloads come off the wire as `unknown`: another client (a newer app
// build, this web app) may add fields, and a hand-edited row may be
// missing some. Everything here tolerates that — fields we do not know
// about are ignored, records we cannot make sense of are skipped rather
// than bricking the whole pull.

import {
  GOALS_PAYLOAD_VERSION,
  INTAKE_TYPES,
  WEIGHT_GOALS,
  normalizeNutriments,
  parseRecordKey,
  type ActivityPayload,
  type GoalsPayload,
  type IntakePayload,
  type IntakeType,
  type Meal,
  type MealSource,
  type PhysicalActivity,
  type PhysicalActivityType,
  type RecipeIngredientPayload,
  type RecipePayload,
  type SyncRow,
  type WeightGoal,
  type WeightPayload,
} from './protocol';

export interface WeightRecord {
  /**
   * The id half of the record key — for weights this is the yyyy-MM-dd the
   * app checks the payload's date against. Kept separately from the payload
   * so edits and deletes always target the real key, even if a row was
   * hand-edited into an inconsistent state.
   */
  recordId: string;
  payload: WeightPayload;
}

export interface GoalsRecord {
  /**
   * The id half of the record key — the profile's id, minted by the phone.
   * Edits push under this key; this app never invents one.
   */
  recordId: string;
  payload: GoalsPayload;
  /** The row's updated_at — breaks ties if more than one goals row exists. */
  updatedAt: string;
}

export interface DecodedRecords {
  intakes: IntakePayload[];
  activities: ActivityPayload[];
  weights: WeightRecord[];
  recipes: RecipePayload[];
  /** The profile's goals row, or null when no goals record has been pushed
   * yet (the phone creates it on its first sync). */
  goals: GoalsRecord | null;
}

const MEAL_SOURCES: readonly MealSource[] = [
  'unknown',
  'custom',
  'off',
  'fdc',
  'recipe',
];

const ACTIVITY_TYPES: readonly PhysicalActivityType[] = [
  'bicycling',
  'conditioningExercise',
  'dancing',
  'running',
  'sport',
  'waterActivities',
  'winterActivities',
];

function obj(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function arr(v: unknown): unknown[] | null {
  return Array.isArray(v) ? v : null;
}

function str(v: unknown): string | null {
  return typeof v === 'string' ? v : null;
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function bool(v: unknown): boolean | null {
  return typeof v === 'boolean' ? v : null;
}

export function decodeMeal(raw: unknown): Meal | null {
  const p = obj(raw);
  if (!p) return null;
  const source = MEAL_SOURCES.includes(p.source as MealSource)
    ? (p.source as MealSource)
    : 'unknown';
  return {
    code: str(p.code),
    name: str(p.name),
    brands: str(p.brands),
    thumbnailImageUrl: str(p.thumbnailImageUrl),
    mainImageUrl: str(p.mainImageUrl),
    url: str(p.url),
    mealQuantity: str(p.mealQuantity),
    mealUnit: str(p.mealUnit),
    servingQuantity: num(p.servingQuantity),
    servingUnit: str(p.servingUnit),
    servingSize: str(p.servingSize),
    nutriments: normalizeNutriments(p.nutriments),
    source,
    localImagePath: str(p.localImagePath),
    detailed: bool(p.detailed),
    backendSource: str(p.backendSource),
    machineTranslatedName: bool(p.machineTranslatedName),
    dataVersion: num(p.dataVersion),
  };
}

function decodeIngredient(raw: unknown): RecipeIngredientPayload | null {
  const p = obj(raw);
  if (!p) return null;
  const snapshotMeal = decodeMeal(p.snapshotMeal);
  const amount = num(p.amount);
  const convertedAmountG = num(p.convertedAmountG);
  if (!snapshotMeal || amount === null || convertedAmountG === null) {
    return null;
  }
  return { snapshotMeal, amount, unit: str(p.unit) ?? 'g', convertedAmountG };
}

/** Decodes a goals payload, or null for one this build cannot use: a
 * payload of a version it does not know, or one without a weight goal it
 * recognises. Wrong-typed optional fields read as absent rather than
 * rejecting the row — the same defensive decoding as everywhere here. */
function decodeGoals(p: Record<string, unknown>): GoalsPayload | null {
  const version = p.version;
  if (version != null && version !== GOALS_PAYLOAD_VERSION) return null;
  const weightGoal = p.weightGoal;
  if (!WEIGHT_GOALS.includes(weightGoal as WeightGoal)) return null;
  const rawShares = obj(p.mealKcalSharesPct);
  let mealKcalSharesPct: Record<string, number> | null = null;
  if (rawShares) {
    const shares: Record<string, number> = {};
    for (const [key, value] of Object.entries(rawShares)) {
      const n = num(value);
      if (n !== null) shares[key] = n;
    }
    // An empty map carries no share at all — read it as "no override",
    // the way the phone does.
    mealKcalSharesPct = Object.keys(shares).length > 0 ? shares : null;
  }
  const water = num(p.dailyWaterGoalMl);
  return {
    version: GOALS_PAYLOAD_VERSION,
    weightGoal: weightGoal as WeightGoal,
    weeklyWeightGoalKg: num(p.weeklyWeightGoalKg),
    targetWeightKg: num(p.targetWeightKg),
    caloriesTaperEnabled: p.caloriesTaperEnabled === true,
    kcalAdjustment: num(p.kcalAdjustment),
    carbGoalPct: num(p.carbGoalPct),
    proteinGoalPct: num(p.proteinGoalPct),
    fatGoalPct: num(p.fatGoalPct),
    mealKcalSharesPct,
    dailyWaterGoalMl: water === null ? null : Math.round(water),
    kcalGoal: num(p.kcalGoal),
  };
}

export function decodeRows(rows: SyncRow[]): DecodedRecords {
  const out: DecodedRecords = {
    intakes: [],
    activities: [],
    weights: [],
    recipes: [],
    goals: null,
  };
  // One goals row per profile is the norm; if a hand-edited table carries
  // more, the latest by updated_at wins — the last-write-wins rule the
  // sync itself resolves conflicts by.
  let goalsRecord: GoalsRecord | null = null;

  for (const row of rows) {
    if (row.deleted_at != null) continue;
    const parsed = parseRecordKey(row.record_key);
    if (!parsed) continue;
    const p = obj(row.payload);
    if (!p) continue;

    switch (parsed.kind) {
      case 'intake': {
        const id = str(p.id);
        const dateTime = str(p.dateTime);
        const amount = num(p.amount);
        const meal = decodeMeal(p.meal);
        const type = p.type;
        if (
          !id ||
          !dateTime ||
          amount === null ||
          !meal ||
          !INTAKE_TYPES.includes(type as IntakeType)
        ) {
          continue;
        }
        out.intakes.push({
          id,
          unit: str(p.unit) ?? '',
          amount,
          type: type as IntakeType,
          meal,
          dateTime,
        });
        break;
      }
      case 'activity': {
        const id = str(p.id);
        const date = str(p.date);
        const burnedKcal = num(p.burnedKcal);
        const pa = obj(p.physicalActivityDBO);
        if (!id || !date || burnedKcal === null || !pa) continue;
        const activityType = ACTIVITY_TYPES.includes(
          pa.type as PhysicalActivityType,
        )
          ? (pa.type as PhysicalActivityType)
          : 'conditioningExercise';
        const physicalActivityDBO: PhysicalActivity = {
          code: str(pa.code) ?? '',
          specificActivity: str(pa.specificActivity) ?? '',
          description: str(pa.description) ?? '',
          mets: num(pa.mets) ?? 0,
          tags: (arr(pa.tags) ?? []).filter((t): t is string => typeof t === 'string'),
          type: activityType,
        };
        out.activities.push({
          id,
          duration: num(p.duration) ?? 0,
          burnedKcal,
          date,
          physicalActivityDBO,
          userKcal: num(p.userKcal),
          externalId: str(p.externalId),
          sourceReportedKcal: num(p.sourceReportedKcal),
        });
        break;
      }
      case 'weight': {
        const date = str(p.date);
        const weightKg = num(p.weightKg);
        if (!date || weightKg === null) continue;
        out.weights.push({
          recordId: parsed.id,
          payload: {
            date,
            weightKg,
            note: str(p.note),
          },
        });
        break;
      }
      case 'recipe': {
        const id = str(p.id);
        const name = str(p.name);
        if (!id || !name) continue;
        const ingredients = (arr(p.ingredients) ?? [])
          .map(decodeIngredient)
          .filter((i): i is RecipeIngredientPayload => i !== null);
        const rawTags = arr(p.tags)?.filter(
          (t): t is string => typeof t === 'string',
        );
        out.recipes.push({
          id,
          name,
          description: str(p.description),
          ingredients,
          totalWeightG: num(p.totalWeightG) ?? 0,
          aggregatedNutrimentsPer100: normalizeNutriments(
            p.aggregatedNutrimentsPer100,
          ),
          createdAt: str(p.createdAt) ?? '',
          updatedAt: str(p.updatedAt) ?? '',
          servingsCount: num(p.servingsCount),
          tags: rawTags && rawTags.length > 0 ? rawTags : null,
          // Photos never ride on the wire; a payload that carries one is
          // ignored rather than trusted.
          imagePath: null,
        });
        break;
      }
      case 'goals': {
        const goals = decodeGoals(p);
        if (!goals) continue;
        if (
          !goalsRecord ||
          Date.parse(row.updated_at) >= Date.parse(goalsRecord.updatedAt)
        ) {
          goalsRecord = {
            recordId: parsed.id,
            payload: goals,
            updatedAt: row.updated_at,
          };
        }
        break;
      }
    }
  }

  out.goals = goalsRecord;
  return out;
}