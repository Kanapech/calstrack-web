import { useState, type ReactNode } from 'react';
import { fmtNum } from '../lib/format';
import { mealPicture } from '../lib/meals';
import { sourceChipLabel } from '../lib/foodSearch';
import { KCAL_PER_G } from '../lib/totals';
import { mealName, type Meal, type MealNutriments } from '../lib/protocol';
import { ChevronDownIcon } from './icons';
import { OffLink } from './OffLink';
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
  /** The headline row (energy): every cell a notch bolder. */
  emph?: boolean;
}

/** The phone app's main macro table — same rows, order, and units. */
const MAIN_ROWS: NutrRow[] = [
  { label: 'Energy', unit: 'kcal', key: 'energyKcal100', emph: true },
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

/**
 * The reference column's label, in one place so every facts modal words it
 * the same way: a food can be weighed or measured (g or ml), a recipe only
 * ever weighs (g).
 */
export const PER_100_FOOD = 'Per 100 g/ml';
export const PER_100_RECIPE = 'Per 100 g';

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

/** The cell's classes, joined — `undefined` when none are set, so React
 * drops the attribute rather than rendering `class=""`. */
function cellClass(...classes: (string | false | null | undefined)[]): string | undefined {
  const joined = classes.filter(Boolean).join(' ');
  return joined || undefined;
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
              <td className={cellClass(row.sub && 'sub', row.emph && 'emph')}>
                {row.dot ? (
                  <span className={`macro-dot ${row.dot}`} aria-hidden="true" />
                ) : null}
                {row.label}
              </td>
              {columns.map((col) => (
                <td
                  key={col.label}
                  className={cellClass(col.hero && 'entry', row.emph && 'emph')}
                >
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
  icon,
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
  /** The summary's icon, top-left: for a meal, the tile standing in for
   * the photo when the food carries neither (the meal-type icon for
   * items); for a headless summary, the tile beside the title — a cooking
   * pot for recipes, the meal's own icon for a total, the calendar for a
   * day. */
  icon?: ReactNode;
  onClose: () => void;
}) {
  const hasMicro = MICRO_ROWS.some((r) => nutriments[r.key] != null);
  const [showMicro, setShowMicro] = useState(hasMicro);

  // The trio shows the hero column's numbers — the portion you'd actually
  // log — falling back to the last column when none is flagged.
  const hero = columns.find((c) => c.hero) ?? columns[columns.length - 1];

  // The energy-share split bar: the trio's grams at the 4/4/9 kcal-per-gram
  // factors — the same ones the diary's macro goals ride on. Ratios, so the
  // column's scale cancels out; the bar only shows when all three macros
  // are reported and the food's energy is not zero.
  const macroKcal = STATS.map((s) => {
    const g = nutriments[s.key];
    return g == null ? null : g * KCAL_PER_G[s.macro];
  });
  const splitTotal = macroKcal.reduce<number>((sum, k) => sum + (k ?? 0), 0);
  const haveSplit = macroKcal.every((k) => k != null) && splitTotal > 0;

  // Item header pieces, on the one picture rule (lib/meals.ts): the product
  // photo when the meal carries one, else the head-noun emoji for photo-less
  // backend foods.
  const picture = meal ? mealPicture(meal) : null;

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
      // Neither presentation uses the dialog's own heading: foods present
      // themselves in the hero header, headless summaries in the head row
      // with their icon tile. The dialog is still named for assistive tech.
      ariaLabel={title}
      onClose={onClose}
    >
      {meal ? (
        <div className="nutr-hero">
          {picture?.src ? (
            <img
              className="nutr-hero-img"
              src={picture.src}
              alt=""
              loading="lazy"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          ) : picture?.emoji ? (
            <span className="nutr-hero-emoji" aria-hidden="true">
              {picture.emoji}
            </span>
          ) : icon ? (
            /* No photo, no emoji: the icon takes the tile's place — the
               meal's type icon for items. */
            <span className="nutr-hero-icon" aria-hidden="true">
              {icon}
            </span>
          ) : null}
          <div className="nutr-hero-info">
            <div className="nutr-hero-name">{mealName(meal)}</div>
            {meal.brands ? (
              <div className="nutr-hero-brand">{meal.brands}</div>
            ) : null}
            <div className="nutr-hero-meta">
              <span className="src-chip">{sourceChipLabel(meal)}</span>
              <OffLink meal={meal} />
            </div>
          </div>
        </div>
      ) : (
        /* The headless summary's head row: the icon tile leads, the title
           and the recipe's context line sit beside it — the item hero's
           shape at summary scale. */
        <div className="nutr-head">
          {icon ? (
            <span className="nutr-head-icon" aria-hidden="true">
              {icon}
            </span>
          ) : null}
          <div className="nutr-head-text">
            <h3>{title}</h3>
            {description ? (
              <p className="nutr-desc">{description}</p>
            ) : null}
          </div>
        </div>
      )}
      {/* The headline number: the hero column's energy, big and alone —
          every summary window leads with it, whatever it summarizes. */}
      <div className="nutr-energy">
        <b>
          {nutriments.energyKcal100 == null
            ? '—'
            : fmtNum(nutriments.energyKcal100 * hero.scale)}
        </b>
        <span>kcal</span>
      </div>
      <div className="nutr-stats">
        {STATS.map((s) => {
          const per100 = nutriments[s.key];
          return (
            <div className={`nutr-stat ${s.macro}`} key={s.macro}>
              <span className={`macro-dot ${s.macro}`} aria-hidden="true" />
              <span className="stat-value">
                <b>{per100 == null ? '—' : fmtNum(per100 * hero.scale)}</b>
                {per100 != null ? <span className="stat-unit">g</span> : null}
              </span>
              <span className="stat-label">{s.label}</span>
            </div>
          );
        })}
      </div>
      {/* The trio's shape as one bar: where this food's energy comes from,
          each segment the macro's own color, in the tiles' left-to-right
          order. It shows the food's composition, so every portion of it
          reads the same. */}
      {haveSplit ? (
        <div
          className="nutr-split"
          role="img"
          aria-label={STATS.map(
            (s, i) =>
              `${s.label} ${Math.round(((macroKcal[i] ?? 0) / splitTotal) * 100)}%`,
          ).join(', ') + ' of energy'}
        >
          {macroKcal.map((k, i) => (
            <span
              className={STATS[i].macro}
              key={STATS[i].macro}
              style={{ width: `${(((k ?? 0) / splitTotal) * 100).toFixed(2)}%` }}
            />
          ))}
        </div>
      ) : null}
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
            {/* The fold, the diary's and the recipes' wrapper: a 0fr → 1fr
                grid track plus an opacity fade, the table mounted either
                way and inert while folded — the chevron above rotates
                with it. */}
            <div
              className={`meal-rows${showMicro ? ' is-open' : ''}`}
              inert={!showMicro}
            >
              <div className="meal-rows-inner">
                {/* Its own scroll wrapper: the fold's hidden overflow would
                    otherwise clip the table's min-width on narrow dialogs
                    instead of letting the wrapper scroll it. */}
                <div className="nutr-scroll">
                  <NutrTable
                    rows={MICRO_ROWS}
                    nutriments={nutriments}
                    columns={columns}
                  />
                </div>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}