import { useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { useRecords } from '../state/useRecords';
import { RecipeEditor } from '../components/RecipeEditor';
import { NutritionModal, type NutrColumn } from '../components/NutritionModal';
import { useConfirm } from '../components/ConfirmDialog';
import { ChevronDownIcon, InfoIcon } from '../components/icons';
import { Banner } from '../components/ui';
import { collectKnownMeals } from '../lib/meals';
import { fmtKcal, fmtNum } from '../lib/format';
import { mealName, type RecipePayload } from '../lib/protocol';

/**
 * The expanded row's ingredient list. Nutrition lives in the modal behind
 * the row's ⓘ button, so it isn't duplicated here.
 */
function RecipeDetail({ recipe }: { recipe: RecipePayload }) {
  return (
    <div style={{ padding: '4px 0 8px' }}>
      {recipe.description ? (
        <p className="muted small" style={{ margin: '0 0 8px' }}>
          {recipe.description}
        </p>
      ) : null}
      <table className="table">
        <thead>
          <tr>
            <th>Ingredient</th>
            <th className="num">Amount</th>
            <th className="num">Grams</th>
          </tr>
        </thead>
        <tbody>
          {recipe.ingredients.map((ing, i) => (
            <tr key={i}>
              <td>{mealName(ing.snapshotMeal)}</td>
              <td className="num">
                {fmtNum(ing.amount)} {ing.unit}
              </td>
              <td className="num">{fmtNum(ing.convertedAmountG)} g</td>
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
 * column, which then becomes the hero since that's the portion you log.
 */
function recipeColumns(recipe: RecipePayload): NutrColumn[] {
  const totalScale = recipe.totalWeightG / 100;
  const servings =
    recipe.servingsCount != null && recipe.servingsCount > 0
      ? recipe.servingsCount
      : null;
  const columns: NutrColumn[] = [
    { label: 'Per 100 g', scale: 1 },
    { label: 'Recipe total', scale: totalScale, hero: servings == null },
  ];
  if (servings != null) {
    columns.push({
      label: `Per serving (÷ ${servings})`,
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
  const [nutrition, setNutrition] = useState<RecipePayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();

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

  async function onDelete(recipe: RecipePayload) {
    const ok = await confirm(
      `Delete "${recipe.name}"?`,
      'The phone removes it on its next sync.',
    );
    if (!ok) return;
    setError(null);
    try {
      await remove('recipe', recipe.id, recipe);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      {confirmDialog}
      {error ? <Banner kind="error">{error}</Banner> : null}

      <div className="page-head">
        <h2>Recipes</h2>
        <button
          className="btn btn-primary"
          onClick={() => setEditor({ existing: null })}
        >
          + New recipe
        </button>
      </div>

      <div className="card">
        {sorted.length === 0 ? (
          <div className="empty">
            No recipes yet. Create one, or sync from the phone.
          </div>
        ) : (
          sorted.map((r) => {
            const isOpen = expanded === r.id;
            const per = r.aggregatedNutrimentsPer100;
            const kcal100 = per.energyKcal100;
            // Per-100 g chips, same reported-only rule as the diary rows.
            const chips = [
              {
                macro: 'carbs',
                label: 'carbs',
                value: per.carbohydrates100,
              },
              { macro: 'fat', label: 'fat', value: per.fat100 },
              {
                macro: 'protein',
                label: 'protein',
                value: per.proteins100,
              },
            ].filter(
              (c): c is { macro: 'carbs' | 'fat' | 'protein'; label: string; value: number } =>
                c.value != null,
            );
            return (
              <div className="row-item" key={r.id}>
                <div className="row-main">
                  <button
                    type="button"
                    className="row-title row-expand"
                    aria-expanded={isOpen}
                    onClick={() => setExpanded(isOpen ? null : r.id)}
                  >
                    <ChevronDownIcon width={14} height={14} />
                    <span className="row-name">{r.name}</span>
                  </button>
                  <div className="row-sub">
                    {r.ingredients.length} ingredient
                    {r.ingredients.length === 1 ? '' : 's'} ·{' '}
                    {fmtNum(r.totalWeightG)} g
                    {r.servingsCount != null && r.servingsCount > 0
                      ? ` · ${r.servingsCount} servings`
                      : ''}
                  </div>
                  {chips.length > 0 ? (
                    <div className="macro-chips">
                      {chips.map((c) => (
                        <span className="macro-chip" key={c.macro}>
                          <span
                            className={`macro-dot ${c.macro}`}
                            aria-hidden="true"
                          />
                          <span>
                            <b>{fmtNum(c.value)}</b> g {c.label}
                          </span>
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
                <div className="row-value">
                  {kcal100 != null ? fmtKcal(kcal100) : '—'}{' '}
                  <span className="unit">kcal/100 g</span>
                </div>
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-icon"
                    onClick={() => setNutrition(r)}
                    title="Full nutrition facts"
                    aria-label={`Nutrition facts for ${r.name}`}
                  >
                    <InfoIcon width={15} height={15} />
                  </button>
                  <button
                    className="btn btn-sm btn-ghost"
                    onClick={() => setEditor({ existing: r })}
                  >
                    Edit
                  </button>
                  <button
                    className="btn btn-sm btn-ghost"
                    onClick={() => void onDelete(r)}
                  >
                    Delete
                  </button>
                </div>
                {isOpen ? (
                  <div style={{ flexBasis: '100%' }}>
                    <RecipeDetail recipe={r} />
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>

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
          nutriments={nutrition.aggregatedNutrimentsPer100}
          columns={recipeColumns(nutrition)}
          onClose={() => setNutrition(null)}
        />
      ) : null}
    </>
  );
}