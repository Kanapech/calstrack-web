import { useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { useRecords } from '../state/useRecords';
import { RecipeEditor } from '../components/RecipeEditor';
import { useConfirm } from '../components/ConfirmDialog';
import { Banner } from '../components/ui';
import { collectKnownMeals } from '../lib/meals';
import { fmtKcal, fmtNum } from '../lib/format';
import { mealName, type MealNutriments, type RecipePayload } from '../lib/protocol';

/** Macro rows shown in the detail view (micronutrients stay on the phone). */
const DETAIL_ROWS: {
  key: keyof MealNutriments;
  label: string;
  unit: string;
}[] = [
  { key: 'energyKcal100', label: 'Energy', unit: 'kcal' },
  { key: 'carbohydrates100', label: 'Carbs', unit: 'g' },
  { key: 'fat100', label: 'Fat', unit: 'g' },
  { key: 'proteins100', label: 'Protein', unit: 'g' },
  { key: 'fiber100', label: 'Fiber', unit: 'g' },
  { key: 'sugars100', label: 'Sugars', unit: 'g' },
  { key: 'saturatedFat100', label: 'Saturated fat', unit: 'g' },
];

function RecipeDetail({ recipe }: { recipe: RecipePayload }) {
  const per = recipe.aggregatedNutrimentsPer100;
  const totalKcal =
    per.energyKcal100 != null
      ? (per.energyKcal100 * recipe.totalWeightG) / 100
      : null;
  const servings =
    recipe.servingsCount != null && recipe.servingsCount > 0
      ? recipe.servingsCount
      : null;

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

      <table className="table" style={{ marginTop: 10 }}>
        <thead>
          <tr>
            <th>Nutrient</th>
            <th className="num">Per 100 g</th>
            <th className="num">
              Recipe total{servings ? ` (÷ ${servings} servings)` : ''}
            </th>
          </tr>
        </thead>
        <tbody>
          {DETAIL_ROWS.map(({ key, label, unit }) => {
            const v = per[key];
            if (v == null) return null;
            const total = (v * recipe.totalWeightG) / 100;
            return (
              <tr key={key}>
                <td>{label}</td>
                <td className="num">
                  {fmtNum(v)} {unit}
                </td>
                <td className="num">
                  {fmtNum(total)} {unit}
                  {servings ? (
                    <span className="muted">
                      {' '}
                      ({fmtNum(total / servings)} / serving)
                    </span>
                  ) : null}
                </td>
              </tr>
            );
          })}
          {totalKcal != null ? null : (
            <tr>
              <td colSpan={3} className="muted small">
                No energy data on any ingredient.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function RecipesPage() {
  const { remove } = useStore();
  const { intakes, recipes } = useRecords();
  const [editor, setEditor] = useState<{
    existing: RecipePayload | null;
  } | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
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
            const kcal100 = r.aggregatedNutrimentsPer100.energyKcal100;
            return (
              <div className="row-item" key={r.id}>
                <div className="row-main">
                  <button
                    type="button"
                    className="row-title btn btn-sm btn-ghost"
                    style={{ padding: 0, textAlign: 'left' }}
                    onClick={() => setExpanded(isOpen ? null : r.id)}
                  >
                    {isOpen ? '▾ ' : '▸ '}
                    {r.name}
                  </button>
                  <div className="row-sub">
                    {r.ingredients.length} ingredient
                    {r.ingredients.length === 1 ? '' : 's'} ·{' '}
                    {fmtNum(r.totalWeightG)} g
                    {r.servingsCount != null && r.servingsCount > 0
                      ? ` · ${r.servingsCount} servings`
                      : ''}
                  </div>
                </div>
                <div className="row-value">
                  {kcal100 != null ? fmtKcal(kcal100) : '—'}{' '}
                  <span className="unit">kcal/100 g</span>
                </div>
                <div className="row-actions">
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
    </>
  );
}