import { useState, type ReactNode } from 'react';
import { fmtNum } from '../lib/format';
import { resolveFoodEmoji } from '../lib/foodEmoji';
import { offProductPageUrl, sourceChipLabel } from '../lib/foodSearch';
import { mealName, type Meal, type MealNutriments } from '../lib/protocol';
import { ChevronDownIcon, ExternalLinkIcon } from './icons';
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

/**
 * One value column of the table. The per-100 reference is just a column
 * with scale 1; a logged amount or recipe total is a larger scale.
 */
export interface NutrColumn {
  label: string;
  /** Multiplier applied to the per-100 values for this column. */
  scale: number;
  /** The hero column: bold values, and the scale the stat trio follows. */
  hero?: boolean;
}

/** A value the food never reported is "—" in every column, so it never
 * reads as a real 0 (the phone app's #1474 rule). */
function cellText(
  per100: number | null,
  unit: string,
  scale: number,
): string {
  if (per100 == null) return '—';
  return `${fmtNum(per100 * scale)} ${unit}`;
}

function NutrTable({
  rows,
  nutriments,
  columns,
  header,
}: {
  rows: NutrRow[];
  nutriments: MealNutriments;
  columns: NutrColumn[];
  /** Optional column headers; the micronutrient table omits them. */
  header?: ReactNode;
}) {
  return (
    <table className="nutr-table">
      {/* Shared column geometry: the label column takes 40% and the value
          columns split the rest evenly, so every table's columns land in
          the same places whatever the cells hold. */}
      <colgroup>
        <col />
        {columns.map((col) => (
          <col key={col.label} />
        ))}
      </colgroup>
      {header}
      <tbody>
        {rows.map((row) => {
          const per100 = nutriments[row.key];
          return (
            <tr key={row.key}>
              <td className={row.sub ? 'sub' : undefined}>
                {row.dot ? (
                  <span className={`macro-dot ${row.dot}`} aria-hidden="true" />
                ) : null}
                {row.label}
              </td>
              {columns.map((col) => (
                <td key={col.label} className={col.hero ? 'entry' : undefined}>
                  {cellText(per100, row.unit, col.scale)}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * The full nutrient picture for one food, presented like a product page:
 * when the caller passes the `meal`, an item header heads the dialog — the
 * name and brand beside the photo (or emoji fallback), the source, and the
 * OFF link. The table itself is the phone app's MealDetailNutrimentsTable —
 * one reference column (per 100) plus whatever scaled columns the caller
 * needs: a logged amount, a recipe total, a per-serving breakdown. The
 * stat trio mirrors MealDetailMacroNutrients and follows the hero column.
 * Section headers label the two tables; micronutrients collapse like the
 * phone's ExpansionTile and open when the food carries micro data.
 */
export function NutritionModal({
  title,
  meal,
  description,
  nutriments,
  columns,
  onClose,
}: {
  title: string;
  /** The food behind the numbers, when there is one — its photo, brand,
   * and source head the modal as an item presentation. Recipes pass none. */
  meal?: Meal;
  /** The recipe's description, under the dialog title — a recipe presents
   * itself by name and a line of context before the numbers. Foods carry
   * none. */
  description?: string;
  /** Per-100 g/ml values; each column scales these by its own factor. */
  nutriments: MealNutriments;
  columns: NutrColumn[];
  onClose: () => void;
}) {
  const hasMicro = MICRO_ROWS.some((r) => nutriments[r.key] != null);
  const [showMicro, setShowMicro] = useState(hasMicro);

  // The trio shows the hero column's numbers — the portion you'd actually
  // log — falling back to the last column when none is flagged.
  const hero = columns.find((c) => c.hero) ?? columns[columns.length - 1];

  // Item header pieces, mirroring MealSummary's picture rules: the product
  // photo when the meal carries one, else the head-noun emoji for photo-less
  // backend foods.
  const heroImage = meal ? (meal.thumbnailImageUrl ?? meal.mainImageUrl) : null;
  const heroEmoji =
    meal && !heroImage && meal.source === 'fdc'
      ? resolveFoodEmoji(mealName(meal))
      : null;
  const offUrl = meal ? offProductPageUrl(meal) : null;

  const header: ReactNode = (
    <thead>
      <tr>
        <th />
        {columns.map((col) => (
          <th key={col.label} className={col.hero ? 'hero' : undefined}>
            {col.label}
          </th>
        ))}
      </tr>
    </thead>
  );

  return (
    <Modal
      wide
      // Foods present themselves in the hero header — the name sits beside
      // its photo there, not as a top-of-dialog heading. Recipes carry no
      // meal and keep the plain heading; either way the dialog is named
      // for assistive tech.
      title={meal ? undefined : title}
      ariaLabel={title}
      onClose={onClose}
    >
      {/* The recipe's context line, right under the title — the first thing
          read before the numbers. */}
      {description ? (
        <p className="nutr-desc">{description}</p>
      ) : null}
      {meal ? (
        <div className="nutr-hero">
          {heroImage ? (
            <img
              className="nutr-hero-img"
              src={heroImage}
              alt=""
              loading="lazy"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          ) : heroEmoji ? (
            <span className="nutr-hero-emoji" aria-hidden="true">
              {heroEmoji}
            </span>
          ) : null}
          <div className="nutr-hero-info">
            <div className="nutr-hero-name">{mealName(meal)}</div>
            {meal.brands ? (
              <div className="nutr-hero-brand">{meal.brands}</div>
            ) : null}
            <div className="nutr-hero-meta">
              <span className="src-chip">{sourceChipLabel(meal)}</span>
              {offUrl ? (
                <a
                  className="summary-off-link"
                  href={offUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLinkIcon width={12} height={12} />
                  View on Open Food Facts
                </a>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
      <div className="nutr-stats">
        {STATS.map((s) => {
          const per100 = nutriments[s.key];
          return (
            <div className="nutr-stat" key={s.macro}>
              <span className={`macro-dot ${s.macro}`} aria-hidden="true" />
              <b>
                {per100 == null ? '—' : `${fmtNum(per100 * hero.scale)} g`}
              </b>
              <span className="stat-label">{s.label}</span>
            </div>
          );
        })}
      </div>
      {/* Three value columns can outgrow a narrow dialog, so the tables
          scroll sideways instead of clipping. */}
      <div className="nutr-scroll">
        <div className="nutr-section">Macronutrients</div>
        <NutrTable
          rows={MAIN_ROWS}
          nutriments={nutriments}
          columns={columns}
          header={header}
        />
        {hasMicro ? (
          <>
            <button
              type="button"
              className="nutr-section nutr-section-toggle"
              aria-expanded={showMicro}
              onClick={() => setShowMicro((v) => !v)}
            >
              Micronutrients
              <ChevronDownIcon width={15} height={15} />
            </button>
            {showMicro ? (
              <NutrTable
                rows={MICRO_ROWS}
                nutriments={nutriments}
                columns={columns}
              />
            ) : null}
          </>
        ) : null}
      </div>
    </Modal>
  );
}