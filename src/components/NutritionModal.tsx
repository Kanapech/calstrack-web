import { useState, type ReactNode } from 'react';
import { fmtNum } from '../lib/format';
import {
  mealName,
  type IntakePayload,
  type MealNutriments,
} from '../lib/protocol';
import { ChevronDownIcon } from './icons';
import { Modal } from './ui';

interface NutrRow {
  label: string;
  unit: string;
  key: keyof MealNutriments;
  /** Indented under the row above (sugars below carbs, like the phone app). */
  sub?: boolean;
}

/** The phone app's main macro table — same rows, order, and units. */
const MAIN_ROWS: NutrRow[] = [
  { label: 'Energy', unit: 'kcal', key: 'energyKcal100' },
  { label: 'Fat', unit: 'g', key: 'fat100' },
  { label: 'Saturated fat', unit: 'g', key: 'saturatedFat100', sub: true },
  { label: 'Carbohydrates', unit: 'g', key: 'carbohydrates100' },
  { label: 'Sugars', unit: 'g', key: 'sugars100', sub: true },
  { label: 'Fiber', unit: 'g', key: 'fiber100' },
  { label: 'Protein', unit: 'g', key: 'proteins100' },
];

/** The phone app's micronutrient expansion — same rows, order, and units. */
const MICRO_ROWS: NutrRow[] = [
  { label: 'Monounsaturated fat', unit: 'g', key: 'monounsaturatedFat100' },
  { label: 'Polyunsaturated fat', unit: 'g', key: 'polyunsaturatedFat100' },
  { label: 'Trans fat', unit: 'g', key: 'transFat100' },
  { label: 'Cholesterol', unit: 'mg', key: 'cholesterol100' },
  { label: 'Sodium', unit: 'mg', key: 'sodium100' },
  { label: 'Potassium', unit: 'mg', key: 'potassium100' },
  { label: 'Magnesium', unit: 'mg', key: 'magnesium100' },
  { label: 'Calcium', unit: 'mg', key: 'calcium100' },
  { label: 'Iron', unit: 'mg', key: 'iron100' },
  { label: 'Zinc', unit: 'mg', key: 'zinc100' },
  { label: 'Phosphorus', unit: 'mg', key: 'phosphorus100' },
  { label: 'Vitamin A', unit: 'µg', key: 'vitaminA100' },
  { label: 'Vitamin C', unit: 'mg', key: 'vitaminC100' },
  { label: 'Vitamin D', unit: 'µg', key: 'vitaminD100' },
  { label: 'Vitamin B6', unit: 'mg', key: 'vitaminB6100' },
  { label: 'Vitamin B12', unit: 'µg', key: 'vitaminB12100' },
  { label: 'Niacin', unit: 'mg', key: 'niacin100' },
];

/** [per-100 cell, entry cell]; a value the food never reported is "—" in
 * both, so it never reads as a real 0 (the phone app's #1474 rule). */
function cells(
  per100: number | null,
  unit: string,
  scale: number,
): [string, string] {
  if (per100 == null) return ['—', '—'];
  return [`${fmtNum(per100)} ${unit}`, `${fmtNum(per100 * scale)} ${unit}`];
}

function NutrTable({
  rows,
  nutriments,
  scale,
  header,
}: {
  rows: NutrRow[];
  nutriments: MealNutriments;
  scale: number;
  /** Optional column headers; the micronutrient table omits them. */
  header?: ReactNode;
}) {
  return (
    <table className="nutr-table">
      {header}
      <tbody>
        {rows.map((row) => {
          const [per100, entry] = cells(nutriments[row.key], row.unit, scale);
          return (
            <tr key={row.key}>
              <td className={row.sub ? 'sub' : undefined}>{row.label}</td>
              <td>{per100}</td>
              <td className="entry">{entry}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * The full nutrient picture for one logged intake: the phone app's
 * MealDetailNutrimentsTable, with a second column scaled to the logged
 * amount. Micronutrients collapse like the phone's ExpansionTile and open
 * when the food actually carries micro data.
 */
export function NutritionModal({
  intake,
  onClose,
}: {
  intake: IntakePayload;
  onClose: () => void;
}) {
  const n = intake.meal.nutriments;
  // The stored amount is in base units, so every per-100 value scales by
  // amount / 100 — the same math intakeTotals uses.
  const scale = intake.amount / 100;
  const unitLabel = intake.meal.mealUnit ?? 'g/ml';
  const hasMicro = MICRO_ROWS.some((r) => n[r.key] != null);
  const [showMicro, setShowMicro] = useState(hasMicro);

  const header: ReactNode = (
    <thead>
      <tr>
        <th />
        <th>Per 100 g/ml</th>
        <th>
          {fmtNum(intake.amount)} {unitLabel}
        </th>
      </tr>
    </thead>
  );

  return (
    <Modal title={mealName(intake.meal)} onClose={onClose}>
      <NutrTable
        rows={MAIN_ROWS}
        nutriments={n}
        scale={scale}
        header={header}
      />
      {hasMicro ? (
        <>
          <button
            type="button"
            className="nutr-micro-toggle"
            aria-expanded={showMicro}
            onClick={() => setShowMicro((v) => !v)}
          >
            Micronutrients
            <ChevronDownIcon width={15} height={15} />
          </button>
          {showMicro ? (
            <NutrTable rows={MICRO_ROWS} nutriments={n} scale={scale} />
          ) : null}
        </>
      ) : null}
    </Modal>
  );
}