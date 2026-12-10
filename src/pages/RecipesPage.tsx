import { useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { useRecords } from '../state/useRecords';
import { RecipeEditor } from '../components/RecipeEditor';
import { MealThumb } from '../components/MealPicker';
import {
  NutritionModal,
  PER_100_FOOD,
  PER_100_RECIPE,
  type NutrColumn,
} from '../components/NutritionModal';
import { DeleteButton } from '../components/DeleteButton';
import { ChevronDownIcon, InfoIcon, PencilIcon } from '../components/icons';
import { Banner } from '../components/ui';
import { MacroChips } from '../components/MacroChips';
import { macroChips } from '../lib/macroChips';
import { collectKnownMeals } from '../lib/meals';
import { fmtKcal, fmtNum } from '../lib/format';
import { useSaveAction } from '../lib/useSaveAction';
import {
  mealName,
  type RecipeIngredientPayload,
  type RecipePayload,
} from '../lib/protocol';

/**
 * The expanded row's ingredient list. Nutrition lives in the modal behind
 * the row's ⓘ button, so it isn't duplicated here. The description sits
 * under the row's title instead, so it's visible folded as well.
 */
function RecipeDetail({
  recipe,
  onPick,
}: {
  recipe: RecipePayload;
  /** Clicking an ingredient row raises that food's nutrition summary. */
  onPick: (ingredient: RecipeIngredientPayload) => void;
}) {
  return (
    <div style={{ padding: '4px 0 8px' }}>
      {/* No header row: the pill above names the list, the rows speak for
          themselves — a thumbnail, a name, an amount. The table keeps its
          structure for screen readers via the caption-less markup below. */}
      <table className="table" aria-label="Ingredients">
        <tbody>
          {recipe.ingredients.map((ing, i) => (
            /* The row is the food's summary now: clicking it raises the
               nutrition modal for that ingredient, the way a diary row
               does for its intake. */
            <tr
              key={i}
              role="button"
              tabIndex={0}
              onClick={() => onPick(ing)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                onPick(ing);
              }}
            >
              <td>
                {/* The food's picture beside its name — the same thumbnail
                    rule (photo, or the emoji fallback) the picker rows
                    use. */}
                <span className="ing-cell">
                  <MealThumb meal={ing.snapshotMeal} />
                  {mealName(ing.snapshotMeal)}
                </span>
              </td>
              {/* The entered quantity in its own unit — the gram
                  equivalent the nutrition math uses stays out of the
                  table; the facts modal carries the computed numbers. */}
              <td className="num">
                {fmtNum(ing.amount)} {ing.unit}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The modal's value columns for a recipe: the per-100 g reference, the
 * whole-recipe total, and — when the recipe defines servings — a per-serving
 * column, which then becomes the hero since that's the portion you log. The
 * titles stay short so they never wrap — every column title renders on one
 * line at the same height.
 */
function recipeColumns(recipe: RecipePayload): NutrColumn[] {
  const totalScale = recipe.totalWeightG / 100;
  const servings =
    recipe.servingsCount != null && recipe.servingsCount > 0
      ? recipe.servingsCount
      : null;
  const columns: NutrColumn[] = [
    { label: PER_100_RECIPE, scale: 1 },
    { label: 'Recipe total', scale: totalScale, hero: servings == null },
  ];
  if (servings != null) {
    columns.push({
      label: 'Per serving',
      scale: totalScale / servings,
      hero: true,
    });
  }
  return columns;
}

export function RecipesPage() {
  const { remove } = useStore();
  const { intakes, recipes } = useRecords();
  const [editor, setEditor] = useState<{
    existing: RecipePayload | null;
  } | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  // The head's filter box: empty shows everything, a query narrows by name
  // or ingredient (see `visible` below).
  const [filter, setFilter] = useState('');
  const [nutrition, setNutrition] = useState<RecipePayload | null>(null);
  // The ingredient whose summary is open: clicking a table row raises it.
  const [ingredient, setIngredient] = useState<RecipeIngredientPayload | null>(
    null,
  );
  const { error, run } = useSaveAction();

  const knownMeals = useMemo(
    () =>
      collectKnownMeals([
        ...intakes.map((i) => i.meal),
        ...recipes.flatMap((r) => r.ingredients.map((ing) => ing.snapshotMeal)),
      ]),
    [intakes, recipes],
  );

  // Most recently touched first.
  const sorted = useMemo(
    () =>
      [...recipes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [recipes],
  );

  // The filter narrows by recipe name or by any ingredient's name —
  // cooking by what's in the fridge, not just by dish.
  const q = filter.trim().toLowerCase();
  const visible = useMemo(() => {
    if (!q) return sorted;
    return sorted.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.ingredients.some((ing) =>
          mealName(ing.snapshotMeal).toLowerCase().includes(q),
        ),
    );
  }, [sorted, q]);

  function onDelete(recipe: RecipePayload) {
    void run(() => remove('recipe', recipe.id, recipe));
  }

  return (
    <>
      {error ? <Banner kind="error">{error}</Banner> : null}

      <div className="page-head">
        <h2>Recipes</h2>
        <div className="recipes-head">
          {sorted.length > 0 ? (
            <input
              type="search"
              className="search-input recipe-filter"
              placeholder="Filter by name or ingredient…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label="Filter recipes"
            />
          ) : null}
          <button
            className="btn btn-primary"
            onClick={() => setEditor({ existing: null })}
          >
            + New recipe
          </button>
        </div>
      </div>

      {sorted.length === 0 ? (
        <div className="card">
          <div className="empty">
            No recipes yet. Create one, or sync from the phone.
          </div>
        </div>
      ) : visible.length === 0 ? (
        <div className="card">
          <div className="empty">Nothing matches “{filter.trim()}”.</div>
        </div>
      ) : (
        <div className="recipe-list">
          {visible.map((r) => {
            const isOpen = expanded === r.id;
            const per = r.aggregatedNutrimentsPer100;
            const kcal100 = per.energyKcal100;
            // Per-100 g chips, same reported-only rule as the diary rows.
            const chips = macroChips(per);
            return (
              <section className="recipe-item" key={r.id}>
                {/* The pill IS the recipe, the diary meal's pattern at recipe
                    scale: name toggle on the left, the per-100 g numbers on
                    the right, actions at the end, one rounded bar. Folded,
                    the bar is the whole recipe; deployed, its detail unfurls
                    beneath it inside the animated rows wrapper. */}
                <div
                  className="meal-pill pill-straddle"
                  onClick={(e) => {
                    /* The whole bar toggles the recipe's fold; its own
                       buttons act on their own, so their clicks are ignored
                       here rather than toggling twice. */
                    if ((e.target as HTMLElement).closest('button')) return;
                    setExpanded(isOpen ? null : r.id);
                  }}
                >
                  {/* The round, palette-colored pencil — the recipe's edit
                      action, straddling the pill's top-right corner the same
                      way the diary's meal pencil does. */}
                  <button
                    type="button"
                    className="btn btn-add-round meal-pencil"
                    onClick={() => setEditor({ existing: r })}
                    title="Edit"
                    aria-label={`Edit ${r.name}`}
                  >
                    <PencilIcon width={16} height={16} />
                  </button>
                  <button
                    type="button"
                    className="row-expand meal-toggle"
                    aria-expanded={isOpen}
                    onClick={() => setExpanded(isOpen ? null : r.id)}
                  >
                    <ChevronDownIcon width={14} height={14} />
                    <span className="row-name">{r.name}</span>
                  </button>
                  {/* The batch's shape rides in the pill beside its name —
                      what the recipe weighs and serves, visible folded,
                      without opening the detail. */}
                  <span className="meal-pill-sub">
                    {r.ingredients.length} ingredient
                    {r.ingredients.length === 1 ? '' : 's'} ·{' '}
                    {fmtNum(r.totalWeightG)} g
                    {r.servingsCount != null && r.servingsCount > 0
                      ? ` · ${r.servingsCount} servings`
                      : ''}
                  </span>
                  <span className="meal-pill-summary">
                    <span>
                      {/* "—" when no food reported energy, never a misleading
                          0 — the phone app's #1474 rule. */}
                      {kcal100 != null ? <b>{fmtKcal(kcal100)}</b> : <b>—</b>}{' '}
                      kcal/100 g
                    </span>
                    <MacroChips chips={chips} />
                  </span>
                  <div className="section-title-side">
                    <button
                      type="button"
                      className="btn btn-sm btn-icon"
                      onClick={() => setNutrition(r)}
                      title="Full nutrition facts"
                      aria-label={`Nutrition facts for ${r.name}`}
                    >
                      <InfoIcon width={15} height={15} />
                    </button>
                    {/* The round cross delete, two-step: cross → ? → ✓
                        before the recipe leaves — no dialog. */}
                    <DeleteButton
                      label={`Delete ${r.name}`}
                      onRemove={() => void onDelete(r)}
                    />
                  </div>
                </div>
                {/* The recipe's detail — description, the batch's shape, and
                    the ingredient table — deploys under the pill in the same
                    animated grid track the diary's rows use. */}
                <div
                  className={`meal-rows${isOpen ? ' is-open' : ''}`}
                  inert={!isOpen}
                >
                  <div className="meal-rows-inner">
                    <div className="recipe-detail">
                      {/* The recipe's description — the first thing the
                          deployed detail says about the batch. Its shape
                          (ingredients · weight · servings) lives in the
                          pill above, visible folded. */}
                      {r.description ? (
                        <div className="row-desc">{r.description}</div>
                      ) : null}
                      <RecipeDetail recipe={r} onPick={setIngredient} />
                    </div>
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}

      {editor ? (
        <RecipeEditor
          initial={editor.existing}
          knownMeals={knownMeals}
          onClose={() => setEditor(null)}
        />
      ) : null}

      {nutrition ? (
        <NutritionModal
          title={nutrition.name}
          description={nutrition.description ?? undefined}
          nutriments={nutrition.aggregatedNutrimentsPer100}
          columns={recipeColumns(nutrition)}
          onClose={() => setNutrition(null)}
        />
      ) : null}

      {/* The clicked ingredient's summary: its own food's facts, per 100 g
          and scaled to the amount the recipe enters — the same modal the
          diary rows raise for their intakes. */}
      {ingredient ? (
        <NutritionModal
          title={mealName(ingredient.snapshotMeal)}
          meal={ingredient.snapshotMeal}
          nutriments={ingredient.snapshotMeal.nutriments}
          columns={[
            { label: PER_100_FOOD, scale: 1 },
            {
              label: `${fmtNum(ingredient.amount)} ${ingredient.unit}`,
              scale: ingredient.amount / 100,
              hero: true,
            },
          ]}
          onClose={() => setIngredient(null)}
        />
      ) : null}
    </>
  );
}