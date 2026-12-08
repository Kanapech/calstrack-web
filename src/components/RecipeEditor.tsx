import { useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { MealPicker } from './MealPicker';
import { Select } from './Select';
import { useConfirm } from './ConfirmDialog';
import { Banner, Field, Modal } from './ui';
import { PlusIcon } from './icons';
import { manualMeal } from '../lib/meals';
import { parseNumInput, fmtKcal, fmtNum } from '../lib/format';
import {
  computeRecipeNutrition,
  convertAmountToGrams,
} from '../lib/recipeMath';
import {
  mealName,
  newRecordId,
  toLocalIso,
  type Meal,
  type RecipeIngredientPayload,
  type RecipePayload,
} from '../lib/protocol';

/** Units the app's recipe converter understands — no others are offered. */
const INGREDIENT_UNITS = [
  'g',
  'g/ml',
  'ml',
  'l',
  'cl',
  'dl',
  'kg',
  'mg',
  'oz',
  'fl oz',
  'serving',
] as const;

interface DraftIngredient {
  meal: Meal;
  amountStr: string;
  unit: string;
}

function defaultUnitFor(meal: Meal): string {
  const u = meal.mealUnit;
  return u && (INGREDIENT_UNITS as readonly string[]).includes(u) ? u : 'g';
}

/**
 * Add-or-edit modal for a recipe. Ingredient amounts keep their user-chosen
 * unit; the gram equivalents and the aggregated per-100 g nutrition are
 * computed with the same math the phone uses, so the payload the web writes
 * is indistinguishable from one the app would have produced.
 */
export function RecipeEditor({
  initial,
  knownMeals,
  onClose,
}: {
  initial: RecipePayload | null;
  knownMeals: Meal[];
  onClose: () => void;
}) {
  const { push, remove } = useStore();

  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [servingsStr, setServingsStr] = useState(
    initial?.servingsCount != null ? String(initial.servingsCount) : '',
  );
  const [ingredients, setIngredients] = useState<DraftIngredient[]>(
    initial
      ? initial.ingredients.map((i) => ({
          meal: i.snapshotMeal,
          amountStr: String(i.amount),
          unit: i.unit,
        }))
      : [],
  );

  // Which ingredient slot the picker is open for: an index to replace, or
  // -1 for "append a new one". null = picker closed.
  const [picking, setPicking] = useState<number | null>(null);
  const [manual, setManual] = useState(false);
  const [mName, setMName] = useState('');
  const [mBrands, setMBrands] = useState('');
  const [mKcal, setMKcal] = useState('');
  const [mCarbs, setMCarbs] = useState('');
  const [mFat, setMFat] = useState('');
  const [mProtein, setMProtein] = useState('');
  const [mServing, setMServing] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();

  // Gram equivalent per draft row, null when the unit cannot convert.
  const grams = useMemo(
    () =>
      ingredients.map((ing) => {
        const amount = parseNumInput(ing.amountStr);
        if (amount == null || amount <= 0) return null;
        return convertAmountToGrams(
          amount,
          ing.unit,
          ing.meal.servingQuantity,
        );
      }),
    [ingredients],
  );

  const validRows = ingredients.filter((_, i) => grams[i] != null);
  const preview = useMemo(() => {
    const rows: { nutriments: Meal['nutriments']; convertedAmountG: number }[] =
      [];
    ingredients.forEach((ing, i) => {
      const g = grams[i];
      if (g != null) {
        rows.push({ nutriments: ing.meal.nutriments, convertedAmountG: g });
      }
    });
    return computeRecipeNutrition(rows);
  }, [ingredients, grams]);

  const servingsCount = parseNumInput(servingsStr);

  function setIngredientAt(index: number, meal: Meal) {
    setIngredients((list) => {
      const next = [...list];
      next[index] = { meal, amountStr: '100', unit: defaultUnitFor(meal) };
      return next;
    });
    setPicking(null);
    setManual(false);
    setError(null);
  }

  function appendIngredient(meal: Meal) {
    setIngredients((list) => [
      ...list,
      { meal, amountStr: '100', unit: defaultUnitFor(meal) },
    ]);
    setPicking(null);
    setManual(false);
    setError(null);
  }

  function createCustomFood() {
    const kcal = parseNumInput(mKcal);
    if (!mName.trim() || kcal == null || kcal <= 0) {
      setError('A custom food needs a name and energy per 100 g.');
      return;
    }
    const meal = manualMeal({
      name: mName,
      brands: mBrands,
      kcal100: kcal,
      carbs100: parseNumInput(mCarbs),
      fat100: parseNumInput(mFat),
      protein100: parseNumInput(mProtein),
      servingQuantity: parseNumInput(mServing),
    });
    if (picking != null && picking >= 0) {
      setIngredientAt(picking, meal);
    } else {
      appendIngredient(meal);
    }
    setMName('');
    setMBrands('');
    setMKcal('');
    setMCarbs('');
    setMFat('');
    setMProtein('');
    setMServing('');
  }

  async function save() {
    if (!name.trim()) {
      setError('Recipes need a name.');
      return;
    }
    if (ingredients.length === 0) {
      setError('Add at least one ingredient.');
      return;
    }
    const built: RecipeIngredientPayload[] = [];
    for (let i = 0; i < ingredients.length; i += 1) {
      const ing = ingredients[i];
      const g = grams[i];
      if (g == null) {
        setError(
          `Ingredient "${mealName(ing.meal)}" has an amount or unit the app cannot convert to grams.`,
        );
        return;
      }
      built.push({
        snapshotMeal: ing.meal,
        amount: parseNumInput(ing.amountStr) as number,
        unit: ing.unit,
        convertedAmountG: g,
      });
    }
    const { totalWeightG, per100 } = computeRecipeNutrition(
      built.map((b) => ({
        nutriments: b.snapshotMeal.nutriments,
        convertedAmountG: b.convertedAmountG,
      })),
    );
    const now = toLocalIso(new Date());
    const payload: RecipePayload = {
      id: initial?.id ?? newRecordId(),
      name: name.trim(),
      description: description.trim() || null,
      ingredients: built,
      totalWeightG,
      aggregatedNutrimentsPer100: per100,
      createdAt: initial?.createdAt ?? now,
      updatedAt: now,
      servingsCount:
        servingsCount != null && servingsCount > 0
          ? Math.floor(servingsCount)
          : null,
      // Tags are not editable on the web yet — keep whatever the phone set.
      tags: initial?.tags ?? null,
      imagePath: null,
    };
    setBusy(true);
    setError(null);
    try {
      await push('recipe', payload.id, payload);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function deleteExisting() {
    if (!initial) return;
    const ok = await confirm(
      `Delete "${initial.name}"?`,
      'The phone removes it on its next sync.',
    );
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await remove('recipe', initial.id, initial);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const per = preview.per100;
  const totalKcal =
    per.energyKcal100 != null
      ? (per.energyKcal100 * preview.totalWeightG) / 100
      : null;

  return (
    <Modal
      title={initial ? 'Edit recipe' : 'New recipe'}
      onClose={onClose}
    >
      {confirmDialog}
      {error ? <Banner kind="error">{error}</Banner> : null}

      <Field label="Name">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Monday oatmeal"
          autoFocus={initial == null}
        />
      </Field>
      <Field label="Description (optional)">
        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      <Field label="Servings (optional)" hint="Splits the totals when set.">
        <input
          type="number"
          min="1"
          step="1"
          value={servingsStr}
          onChange={(e) => setServingsStr(e.target.value)}
          placeholder="e.g. 4"
        />
      </Field>

      {picking != null ? (
        manual ? (
          <>
            <p className="muted small">
              A custom food lives only in your log — its numbers are yours to
              set.
            </p>
            <Field label="Name">
              <input
                type="text"
                value={mName}
                onChange={(e) => setMName(e.target.value)}
                placeholder="e.g. Mom's lentils"
                autoFocus
              />
            </Field>
            <div className="field-row">
              <Field label="Brand (optional)">
                <input
                  type="text"
                  value={mBrands}
                  onChange={(e) => setMBrands(e.target.value)}
                />
              </Field>
              <Field label="Energy, kcal per 100 g">
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={mKcal}
                  onChange={(e) => setMKcal(e.target.value)}
                  placeholder="required"
                />
              </Field>
            </div>
            <div className="field-row">
              <Field label="Carbs, g per 100 g (optional)">
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={mCarbs}
                  onChange={(e) => setMCarbs(e.target.value)}
                />
              </Field>
              <Field label="Fat, g per 100 g (optional)">
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={mFat}
                  onChange={(e) => setMFat(e.target.value)}
                />
              </Field>
            </div>
            <div className="field-row">
              <Field label="Protein, g per 100 g (optional)">
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={mProtein}
                  onChange={(e) => setMProtein(e.target.value)}
                />
              </Field>
              <Field
                label="Serving size, g (optional)"
                hint="Lets a serving unit scale for this food."
              >
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={mServing}
                  onChange={(e) => setMServing(e.target.value)}
                />
              </Field>
            </div>
            <div className="modal-actions" style={{ marginTop: 4 }}>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setManual(false)}
              >
                Back to search
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={createCustomFood}
              >
                Use this food
              </button>
            </div>
          </>
        ) : (
          <>
            <MealPicker
              meals={knownMeals}
              onSelect={(m) => {
                if (picking != null && picking >= 0) {
                  setIngredientAt(picking, m);
                } else {
                  appendIngredient(m);
                }
              }}
            />
            <button
              type="button"
              className="btn-add"
              onClick={() => setManual(true)}
            >
              <PlusIcon width={15} height={15} />
              Custom food
            </button>
            <div className="modal-actions">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setPicking(null);
                  setManual(false);
                }}
              >
                Cancel
              </button>
            </div>
          </>
        )
      ) : (
        <>
          <h3 style={{ margin: '12px 0 6px' }}>Ingredients</h3>
          {ingredients.length === 0 ? (
            <div className="empty small">No ingredients yet.</div>
          ) : (
            ingredients.map((ing, i) => {
              const g = grams[i];
              return (
                <div className="card" key={i} style={{ padding: 10, marginBottom: 8 }}>
                  <div className="row-item" style={{ padding: 0, border: 'none' }}>
                    <div className="row-main">
                      <div className="row-title">{mealName(ing.meal)}</div>
                      <div className="row-sub">
                        {g != null
                          ? `≈ ${fmtNum(g)} g`
                          : 'amount/unit cannot convert to grams'}
                      </div>
                    </div>
                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => setPicking(i)}
                      >
                        Change
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() =>
                          setIngredients((list) =>
                            list.filter((_, j) => j !== i),
                          )
                        }
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                  <div className="field-row-3" style={{ marginTop: 6 }}>
                    <Field label="Amount">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={ing.amountStr}
                        onChange={(e) =>
                          setIngredients((list) =>
                            list.map((row, j) =>
                              j === i
                                ? { ...row, amountStr: e.target.value }
                                : row,
                            ),
                          )
                        }
                      />
                    </Field>
                    <Field label="Unit">
                      <Select
                        value={ing.unit}
                        onChange={(u) =>
                          setIngredients((list) =>
                            list.map((row, j) =>
                              j === i ? { ...row, unit: u } : row,
                            ),
                          )
                        }
                        options={INGREDIENT_UNITS.map((u) => ({
                          value: u,
                          label: u,
                        }))}
                        ariaLabel="Ingredient unit"
                        align="left"
                      />
                    </Field>
                  </div>
                </div>
              );
            })
          )}
          <button
            type="button"
            className="btn btn-sm btn-primary"
            style={{ marginTop: 4 }}
            onClick={() => {
              setPicking(-1);
              setManual(false);
            }}
          >
            + Add ingredient
          </button>

          {validRows.length > 0 ? (
            <div className="totals" style={{ marginTop: 14 }}>
              <div className="total-item">
                <div className="label">Total weight</div>
                <div className="value">
                  {fmtNum(preview.totalWeightG)} <small>g</small>
                </div>
              </div>
              <div className="total-item">
                <div className="label">Energy / 100 g</div>
                <div className="value">
                  {per.energyKcal100 != null ? fmtKcal(per.energyKcal100) : '—'}{' '}
                  <small>kcal</small>
                </div>
              </div>
              <div className="total-item">
                <div className="label">Recipe total</div>
                <div className="value">
                  {totalKcal != null ? fmtKcal(totalKcal) : '—'} <small>kcal</small>
                </div>
              </div>
              {servingsCount != null && servingsCount > 0 && totalKcal != null ? (
                <div className="total-item">
                  <div className="label">Per serving</div>
                  <div className="value">
                    {fmtKcal(totalKcal / Math.floor(servingsCount))}{' '}
                    <small>kcal</small>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </>
      )}

      {picking == null ? (
        <div className="modal-actions">
          {initial ? (
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => void deleteExisting()}
              disabled={busy}
              style={{ marginRight: 'auto' }}
            >
              Delete
            </button>
          ) : null}
          <button
            type="button"
            className="btn"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void save()}
            disabled={busy}
          >
            {busy ? 'Saving…' : initial ? 'Save changes' : 'Create recipe'}
          </button>
        </div>
      ) : null}
    </Modal>
  );
}