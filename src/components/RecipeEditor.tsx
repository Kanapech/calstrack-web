import { useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { MealLine, MealPicker } from './MealPicker';
import { Select } from './Select';
import { useConfirm } from './ConfirmDialog';
import { Banner, Field, Modal } from './ui';
import { ChevronDownIcon, InfoIcon, PlusIcon } from './icons';
import { NutritionModal, type NutrColumn } from './NutritionModal';
import { manualMeal, mealDedupeKey } from '../lib/meals';
import { parseNumInput, fmtKcal, fmtNum } from '../lib/format';
import { useIsWide } from '../lib/useIsWide';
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
 *
 * Adding supports multi-select: the picker sits near the top and tapping
 * foods toggles them in and out, each landing with its own amount and
 * unit — the add-intake editor's pattern. Editing keeps the single-row
 * "Change" flow for replacing one ingredient — and the same inline
 * picker for adding more. Every ingredient
 * row carries its picture top-left with the name aligned to its top
 * edge, macro chips beneath on one line, then the amount/unit pair
 * with its Change/Remove buttons sharing the line below (quantity
 * left, buttons right), with its full-facts ⓘ in the
 * row's top-right corner. On wide screens the ingredients collect in
 * their own column beside the picker: the heading keeps the count and
 * the running kcal in view even folded away, the list inside scrolls in
 * place, and the summary with the totals and the per-100 g macro resume
 * sits beneath it — all without scrolling past the search. Narrow
 * screens stack the column under the picker and fold it from its
 * heading, and the replace-one-ingredient flow keeps the stacked
 * layout. The recipe's full nutrition facts open from the ⓘ beside the
 * dialog title.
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

  // Edit mode only: which ingredient slot the single picker is open for —
  // an index to replace. null = picker closed. The add flow never sets this;
  // its picker is inline and multi-select.
  const [picking, setPicking] = useState<number | null>(null);
  // Whether the ingredient zone is unfolded. Folding it hides the list
  // and its summary — the heading keeps the count and running kcal in
  // view either way.
  const [listOpen, setListOpen] = useState(true);
  // Wide screens open the dialog into the two-pane split: the ingredient
  // column sits beside the picker and never folds — its heading is a label,
  // not a toggle. Narrow screens stack and fold it from the heading.
  const wide = useIsWide();
  const [manual, setManual] = useState(false);
  const [mName, setMName] = useState('');
  const [mBrands, setMBrands] = useState('');
  const [mKcal, setMKcal] = useState('');
  const [mCarbs, setMCarbs] = useState('');
  const [mFat, setMFat] = useState('');
  const [mProtein, setMProtein] = useState('');
  const [mServing, setMServing] = useState('');

  // The ingredient whose ⓘ was tapped — its full nutrition facts, with a
  // second column for what that amount contributes to the recipe.
  const [nutrition, setNutrition] = useState<{
    meal: Meal;
    grams: number | null;
  } | null>(null);
  // The recipe's own full nutrition facts, opened from the summary row's ⓘ.
  const [recipeFacts, setRecipeFacts] = useState(false);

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

  /**
   * Multi-select toggle for the add flow: tapping a food in the inline
   * picker adds it as an ingredient with its default amount and unit;
   * tapping it again takes it back out. Identity is the dedupe key — the
   * same one the picker uses to mark picked rows.
   */
  function toggleIngredient(meal: Meal) {
    const key = mealDedupeKey(meal);
    setIngredients((list) => {
      if (key) {
        const i = list.findIndex((ing) => mealDedupeKey(ing.meal) === key);
        if (i >= 0) return list.filter((_, j) => j !== i);
      }
      return [...list, { meal, amountStr: '100', unit: defaultUnitFor(meal) }];
    });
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

  // The recipe's macro resume: per-100 g pills with colored dots — the
  // recipe list rows' pattern — only the macros the aggregated numbers
  // actually report.
  const recipeChips = [
    { macro: 'carbs', label: 'carbs', value: per.carbohydrates100 },
    { macro: 'fat', label: 'fat', value: per.fat100 },
    { macro: 'protein', label: 'protein', value: per.proteins100 },
  ].filter(
    (c): c is { macro: string; label: string; value: number } =>
      c.value != null,
  );

  // The facts modal's columns: the per-100 g reference, the whole-recipe
  // total, and — when servings are set — the per-serving portion, which
  // then becomes the hero. The same shape as the recipe list's modal.
  // Column titles stay short so they never wrap: every title renders on
  // one line at the same height.
  const servingsForFacts =
    servingsCount != null && servingsCount > 0
      ? Math.floor(servingsCount)
      : null;
  const totalScale = preview.totalWeightG / 100;
  const recipeFactColumns: NutrColumn[] = [
    { label: 'Per 100 g', scale: 1 },
    { label: 'Recipe total', scale: totalScale, hero: servingsForFacts == null },
  ];
  if (servingsForFacts != null) {
    recipeFactColumns.push({
      label: 'Per serving',
      scale: totalScale / servingsForFacts,
      hero: true,
    });
  }

  return (
    <Modal
      title={initial ? 'Edit recipe' : 'New recipe'}
      headerActions={
        <button
          type="button"
          className="btn btn-sm btn-icon"
          onClick={() => setRecipeFacts(true)}
          title="Full nutrition facts"
          aria-label="Nutrition facts for this recipe"
          disabled={validRows.length === 0}
        >
          <InfoIcon width={15} height={15} />
        </button>
      }
      onClose={onClose}
      // The ingredient-list flow opens into the two-pane split on wide
      // screens; the custom-food form and the single-row replace flow keep
      // the compact dialog.
      className={picking == null && !manual ? 'modal-split' : undefined}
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

      {manual ? (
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
      ) : picking != null ? (
        // Edit mode's single-row replace: the picker swaps one ingredient.
        <>
          <MealPicker
            meals={knownMeals}
            onSelect={(m) => {
              setIngredientAt(picking, m);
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
      ) : (
        // ---- Add/edit mode: multi-select — tap foods, set amounts, save ----
        // Two panes on wide screens: the search holds the left, the ingredient
        // list and the recipe's summary the right — what's picked is always in
        // view, no scrolling past the picker. The recipe's own fields (name,
        // description, servings) sit above the split at full width. Narrow
        // screens stack the panes and the list folds as before.
        <div className="editor-split">
          <div className="editor-main">
            {/* The search stays put while foods are tapped in — the
                add-intake editor's pattern. */}
            {ingredients.length === 0 ? (
              <p className="muted small picked-intro">
                Tap foods to add them — each ingredient keeps its own amount
                and unit.
              </p>
            ) : null}

            {/* The picker stays near the top so the search never moves while
                foods are tapped in; the wrapper keeps it from hugging the
                fields above. */}
            <div className="ing-add">
              <MealPicker
                meals={knownMeals}
                multi
                picked={ingredients.map((ing) => ing.meal)}
                onToggle={toggleIngredient}
              />
              <button
                type="button"
                className="btn-add"
                onClick={() => setManual(true)}
              >
                <PlusIcon width={15} height={15} />
                Custom food
              </button>
            </div>
          </div>

          {/* The ingredients collect in their own column beside the picker:
              the heading keeps the count and the running kcal in view even
              folded away, the list inside scrolls in place when the recipe
              grows long, and the summary with the totals and the per-100 g
              macro resume sits beneath — all without scrolling past the
              search. Narrow screens stack the column under the picker and
              fold it from its heading. */}
          <aside className="editor-side">
            {ingredients.length > 0 ? (
              <>
                {wide ? (
                  // Wide pane: the heading is a label, not a toggle — the
                  // column never folds, so no chevron and no click target.
                  <div className="side-heading">
                    <span className="row-name">Ingredients</span>
                    <span className="muted small">
                      ({ingredients.length}
                      {totalKcal != null ? ` · ${fmtKcal(totalKcal)} kcal` : ''})
                    </span>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="row-expand ingredients-toggle"
                    aria-expanded={listOpen}
                    onClick={() => setListOpen((v) => !v)}
                  >
                    <ChevronDownIcon width={14} height={14} />
                    <span className="row-name">Ingredients</span>
                    <span className="muted small">
                      ({ingredients.length}
                      {totalKcal != null ? ` · ${fmtKcal(totalKcal)} kcal` : ''})
                    </span>
                  </button>
                )}
                {(wide || listOpen) ? (
                  <div className="side-fold">
                    {/* The list scrolls in place — the picker's result-list
                        pattern — so a long recipe keeps its summary reachable. */}
                    <div className="ing-list">
                      {ingredients.map((ing, i) => {
                        const g = grams[i];
                        return (
                          <div
                            className="ing-row"
                            key={`${mealDedupeKey(ing.meal)}-${i}`}
                          >
                            {/* The full-nutrition-facts button sits in the row's
                                top-right corner, clear of the controls cluster. */}
                            <button
                              type="button"
                              className="btn btn-sm btn-icon btn-ghost ing-info"
                              onClick={() => setNutrition({ meal: ing.meal, grams: g })}
                              title="Full nutrition facts"
                              aria-label={`Nutrition facts for ${mealName(ing.meal)}`}
                            >
                              <InfoIcon width={15} height={15} />
                            </button>
                            <div
                              className="row-item line-row ing-main"
                              style={{ padding: 0, border: 'none' }}
                            >
                              {/* Picture, name, kcal/100 g, and macro chips scaled by
                                  the converted grams — the same line the diary and the
                                  intake picker's picked rows use. */}
                              <MealLine meal={ing.meal} amount={g} />
                              {/* Amount/unit and the Change/Remove buttons share one
                                  line below the name and macro chips — the quantity
                                  inputs on the left, the buttons on the right. */}
                              <div className="ing-controls">
                                <div className="ing-amounts">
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
                                    placeholder="Amount"
                                    aria-label={`Amount of ${mealName(ing.meal)}`}
                                  />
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
                                </div>
                                <div className="row-actions">
                                  {initial ? (
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-ghost"
                                      onClick={() => setPicking(i)}
                                    >
                                      Change
                                    </button>
                                  ) : null}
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
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {validRows.length > 0 ? (
                      <>
                        {/* The recipe's summary — totals and the per-100 g macro
                            resume — pinned beneath the list. The description
                            lives in the field above; its full facts open from
                            the ⓘ beside the dialog title. */}
                        <div className="totals" style={{ marginTop: 12 }}>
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
                        <div className="recipe-summary">
                          <div className="macro-chips">
                            {recipeChips.map((c) => (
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
                        </div>
                      </>
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : (
              <p className="muted small side-empty">
                Foods you tap collect here — each ingredient keeps its own
                amount, and the recipe's totals gather beneath them.
              </p>
            )}
          </aside>
        </div>
      )}

      {picking == null && !manual ? (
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

      {nutrition ? (
        <NutritionModal
          title={mealName(nutrition.meal)}
          meal={nutrition.meal}
          nutriments={nutrition.meal.nutriments}
          columns={
            nutrition.grams != null && nutrition.grams > 0
              ? [
                  { label: 'Per 100 g/ml', scale: 1 },
                  {
                    // What this ingredient contributes to the recipe: the
                    // per-100 values scaled by its converted grams.
                    label: `≈ ${fmtNum(nutrition.grams)} g`,
                    scale: nutrition.grams / 100,
                    hero: true,
                  },
                ]
              : [{ label: 'Per 100 g/ml', scale: 1 }]
          }
          onClose={() => setNutrition(null)}
        />
      ) : null}

      {recipeFacts ? (
        <NutritionModal
          title={name.trim() || 'Recipe'}
          description={description.trim() || undefined}
          nutriments={per}
          columns={recipeFactColumns}
          onClose={() => setRecipeFacts(false)}
        />
      ) : null}
    </Modal>
  );
}