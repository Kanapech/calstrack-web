// Defensive decoding of `sync_records` payloads into typed records.
//
// Payloads come off the wire as `unknown`: another client (a newer app
// build, this web app) may add fields, and a hand-edited row may be
// missing some. Everything here tolerates that — fields we do not know
// about are ignored, records we cannot make sense of are skipped rather
// than bricking the whole pull.

import {
  INTAKE_TYPES,
  normalizeNutriments,
  parseRecordKey,
  type ActivityPayload,
  type IntakePayload,
  type IntakeType,
  type Meal,
  type MealSource,
  type PhysicalActivity,
  type PhysicalActivityType,
  type RecipeIngredientPayload,
  type RecipePayload,
  type SyncRow,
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

export interface DecodedRecords {
  intakes: IntakePayload[];
  activities: ActivityPayload[];
  weights: WeightRecord[];
  recipes: RecipePayload[];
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

export function decodeRows(rows: SyncRow[]): DecodedRecords {
  const out: DecodedRecords = {
    intakes: [],
    activities: [],
    weights: [],
    recipes: [],
  };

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
    }
  }

  return out;
}