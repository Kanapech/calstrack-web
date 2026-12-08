import { useState, type ReactNode } from 'react';
import { fmtNum } from '../lib/format';
import type { MealNutriments } from '../lib/protocol';
import { ChevronDownIcon } from './icons';
import { Modal } from './ui';

type Macro = 'carbs' | 'fat' | 'protein';

interface NutrRow {
  label: string;
  unit: string;
  key: keyof MealNutriments;
  /** Indented under the row above (sugars below carbs, like the phone app). */
  sub?: boolean;
  /** Colored dot before the label, matching the stat trio above. */
  dot?: Macro;
}

/** The phone app's main macro table — same rows, order, and units. */
const MAIN_ROWS: NutrRow[] = [
  { label: 'Energy', unit: 'kcal', key: 'energyKcal100' },
  { label: 'Fat', unit: 'g', key: 'fat100', dot: 'fat' },
  { label: 'Saturated fat', unit: 'g', key: 'saturatedFat100', sub: true },
  { label: 'Carbohydrates', unit: 'g', key: 'carbohydrates100', dot: 'carbs' },
  { label: 'Sugars', unit: 'g', key: 'sugars100', sub: true },
  { label: 'Fiber', unit: 'g', key: 'fiber100' },
  { label: 'Protein', unit: 'g', key: 'proteins100', dot: 'protein' },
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

/** The stat trio above the table, in the phone's carbs/fat/protein order. */
const STATS: { macro: Macro; label: string; key: keyof MealNutriments }[] = [
  { macro: 'carbs', label: 'Carbs', key: 'carbohydrates100' },
  { macro: 'fat', label: 'Fat', key: 'fat100' },
  { macro: 'protein', label: 'Protein', key: 'proteins100' },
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
              <td className={row.sub ? 'sub' : undefined}>
                {row.dot ? (
                  <span className={`macro-dot ${row.dot}`} aria-hidden="true" />
                ) : null}
                {row.label}
              </td>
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
 * The full nutrient picture for one food: the phone app's
 * MealDetailNutrimentsTable, with a second column scaled to whatever the
 * caller logged (an intake's amount, or a recipe's total weight). The stat
 * trio on top mirrors MealDetailMacroNutrients. Micronutrients collapse
 * like the phone's ExpansionTile and open when the food carries micro data.
 */
export function NutritionModal({
  title,
  nutriments,
  scale,
  perLabel,
  entryLabel,
  onClose,
}: {
  title: string;
  /** Per-100 g/ml values; the second column is these times `scale`. */
  nutriments: MealNutriments;
  scale: number;
  /** Header of the reference column, e.g. "Per 100 g/ml". */
  perLabel: string;
  /** Header of the scaled column, e.g. "150 g" or "Recipe total". */
  entryLabel: string;
  onClose: () => void;
}) {
  const hasMicro = MICRO_ROWS.some((r) => nutriments[r.key] != null);
  const [showMicro, setShowMicro] = useState(hasMicro);

  const header = (
    <thead>
      <tr>
        <th />
        <th>{perLabel}</th>
        <th>{entryLabel}</th>
      </tr>
    </thead>
  );

  return (
    <Modal title={title} onClose={onClose}>
      <div className="nutr-stats">
        {STATS.map((s) => {
          const per100 = nutriments[s.key];
          return (
            <div className="nutr-stat" key={s.macro}>
              <span className={`macro-dot ${s.macro}`} aria-hidden="true" />
              <b>
                {per100 == null ? '—' : `${fmtNum(per100 * scale)} g`}
              </b>
              <span className="stat-label">{s.label}</span>
            </div>
          );
        })}
      </div>
      <NutrTable
        rows={MAIN_ROWS}
        nutriments={nutriments}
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
            <NutrTable rows={MICRO_ROWS} nutriments={nutriments} scale={scale} />
          ) : null}
        </>
      ) : null}
    </Modal>
  );
}