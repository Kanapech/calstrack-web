import { mealName } from './protocol';
import type {
  ActivityPayload,
  IntakePayload,
  RecipePayload,
} from './protocol';
import type { WeightRecord } from './records';

/**
 * CSV export: one plain table per dataset, RFC 4180 quoting and CRLF line
 * endings — the shape spreadsheet apps (Excel, Sheets, Numbers) all read
 * without complaint. Values leave exactly as stored, unformatted: the
 * export is a data copy, not a report.
 */

/** One cell, quoted when it carries a comma, a quote or a line break. */
function cell(v: unknown): string {
  if (v == null) return '';
  const s = typeof v === 'string' ? v : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** A header row plus data rows, as one CSV document. */
export function buildCsv(
  headers: string[],
  rows: readonly (readonly unknown[])[],
): string {
  const lines = [headers.map(cell).join(',')];
  for (const row of rows) lines.push(row.map(cell).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

/** Hand the document to the browser as a download. */
export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Every logged intake, with its food's identity and per-100 numbers. */
export function intakesCsv(intakes: IntakePayload[]): string {
  return buildCsv(
    [
      'id',
      'date_time',
      'type',
      'unit',
      'amount',
      'food',
      'brands',
      'source',
      'energy_kcal_per_100g',
      'carbs_per_100g',
      'fat_per_100g',
      'protein_per_100g',
    ],
    intakes.map((i) => [
      i.id,
      i.dateTime,
      i.type,
      i.unit,
      i.amount,
      mealName(i.meal),
      i.meal.brands,
      i.meal.source,
      i.meal.nutriments.energyKcal100,
      i.meal.nutriments.carbohydrates100,
      i.meal.nutriments.fat100,
      i.meal.nutriments.proteins100,
    ]),
  );
}

/** Every activity, with its burned energy and the DB row it came from. */
export function activitiesCsv(activities: ActivityPayload[]): string {
  return buildCsv(
    [
      'id',
      'date',
      'type',
      'code',
      'activity',
      'mets',
      'duration_min',
      'burned_kcal',
      'user_kcal',
      'external_id',
      'source_reported_kcal',
      'source_app_name',
    ],
    activities.map((a) => [
      a.id,
      a.date,
      a.physicalActivityDBO.type,
      a.physicalActivityDBO.code,
      a.physicalActivityDBO.specificActivity ||
        a.physicalActivityDBO.description,
      a.physicalActivityDBO.mets,
      a.duration,
      a.burnedKcal,
      a.userKcal,
      a.externalId,
      a.sourceReportedKcal,
      a.sourceAppName,
    ]),
  );
}

/** Every weight entry. */
export function weightsCsv(weights: WeightRecord[]): string {
  return buildCsv(
    ['date', 'weight_kg', 'note'],
    weights.map((w) => [w.payload.date, w.payload.weightKg, w.payload.note]),
  );
}

/** Every recipe; its ingredients ride in one column as a readable list. */
export function recipesCsv(recipes: RecipePayload[]): string {
  return buildCsv(
    [
      'id',
      'name',
      'description',
      'servings',
      'total_weight_g',
      'ingredients',
      'energy_kcal_per_100g',
      'carbs_per_100g',
      'fat_per_100g',
      'protein_per_100g',
      'created_at',
      'updated_at',
    ],
    recipes.map((r) => [
      r.id,
      r.name,
      r.description,
      r.servingsCount,
      r.totalWeightG,
      r.ingredients
        .map((ing) => `${mealName(ing.snapshotMeal)} ${ing.amount} ${ing.unit}`)
        .join('; '),
      r.aggregatedNutrimentsPer100.energyKcal100,
      r.aggregatedNutrimentsPer100.carbohydrates100,
      r.aggregatedNutrimentsPer100.fat100,
      r.aggregatedNutrimentsPer100.proteins100,
      r.createdAt,
      r.updatedAt,
    ]),
  );
}