import { useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { MealLine, MealPicker, MealSummary } from './MealPicker';
import { DatePicker } from './DatePicker';
import { TimePicker } from './TimePicker';
import { useConfirm } from './ConfirmDialog';
import { Banner, Field, Modal, Segmented } from './ui';
import { ChevronDownIcon, CloseIcon, InfoIcon, PlusIcon } from './icons';
import { NutritionModal } from './NutritionModal';
import { manualMeal, mealDedupeKey } from '../lib/meals';
import { computeRecipeNutrition } from '../lib/recipeMath';
import { fmtNum, parseNumInput, fmtKcal } from '../lib/format';
import { useIsWide } from '../lib/useIsWide';
import {
  INTAKE_TYPES,
  localDayKey,
  mealName,
  newRecordId,
  toLocalIso,
  type IntakePayload,
  type IntakeType,
  type Meal,
} from '../lib/protocol';

/** The app stores amounts in base units; these are the only labels offered. */
const BASE_UNITS = ['g', 'ml', 'g/ml'] as const;

/** One food picked in the add editor, with its own amount and unit label. */
interface PickedItem {
  meal: Meal;
  amountStr: string;
  unit: string;
  /** Set when this row started life as a logged record (the meal editor's
   * prefilled rows): saving pushes back onto that id instead of creating a
   * new one, and dropping the row queues the record for deletion. */
  existingId?: string;
  existingPayload?: IntakePayload;
}

function nowTime(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes(),
  ).padStart(2, '0')}`;
}

/** The unit label a meal's own unit suggests — drinks default to ml. */
function unitForMeal(meal: Meal | null): string {
  const u = meal?.mealUnit;
  return u === 'ml' || u === 'g/ml' ? u : 'g';
}

function defaultUnitFor(
  meal: Meal | null,
  existing: IntakePayload | null,
): string {
  if (existing) return existing.unit || 'g';
  return unitForMeal(meal);
}

/**
 * Add-or-edit modal for intakes. Amounts are always entered in base units
 * (g / ml), matching how the app stores them — the record's `unit` field is
 * only a display label.
 *
 * Adding supports multi-select: foods are tapped into a picked set, each
 * gets its own amount, and saving writes one intake record per food. On
 * wide screens the dialog opens into two panes: the shared fields and the
 * picker hold the left, the selection collects in its own column on the
 * right — its heading keeps the running kcal in view, its tray scrolls in
 * place, and its totals sit pinned beneath, all without scrolling past the
 * search. Narrow screens stack the panes and the selection folds away from
 * its heading, the recipe editor's ingredient-list pattern. The ⓘ beside
 * the dialog title opens the selection's full nutrition facts. Editing
 * stays single-record, exactly like before.
 *
 * Meal-edit mode sits between the two: opening a diary section's round +
 * prefills the picked set with the meal's current intakes, so the dialog
 * shows what's already logged instead of a blank add form. Saving pushes
 * those rows back onto their existing ids, gives fresh ids to foods added
 * now, and deletes the rows the user dropped — after every push landed, so
 * a failed save never leaves the diary half-edited.
 */
export function IntakeEditor({
  initial,
  initialType,
  knownMeals,
  existingIntakes,
  initialDate,
  onClose,
}: {
  /** Existing record when editing; null when adding. */
  initial: IntakePayload | null;
  initialType: IntakeType;
  knownMeals: Meal[];
  /** The meal's current intakes when opening from a diary section's round +
   * — the editor prefills them so it becomes a meal editor, not a blank add
   * form. Saving updates these records in place and deletes the dropped
   * ones. */
  existingIntakes?: IntakePayload[];
  /** The diary day the editor was opened from; foods added now land on it. */
  initialDate?: string;
  onClose: () => void;
}) {
  const { push, remove } = useStore();

  // Meal-edit mode: opened from a diary section's round + with the meal's
  // current intakes. The add UI below, but prefilled — an empty meal stays
  // in plain add mode, where "Add intake" describes it better.
  const mealEditing = !initial && (existingIntakes?.length ?? 0) > 0;

  const [meal, setMeal] = useState<Meal | null>(initial?.meal ?? null);
  const [manual, setManual] = useState(false);
  const [type, setType] = useState<IntakeType>(initial?.type ?? initialType);
  const [date, setDate] = useState(
    initial
      ? initial.dateTime.slice(0, 10)
      : (initialDate ?? localDayKey(new Date())),
  );
  const [time, setTime] = useState(
    initial ? initial.dateTime.slice(11, 16) : nowTime(),
  );
  const [amountStr, setAmountStr] = useState(
    initial ? String(initial.amount) : '100',
  );
  const [unit, setUnit] = useState(
    defaultUnitFor(initial?.meal ?? null, initial),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();

  // Add-mode multi-select: every food tapped in the picker lands here with
  // its own amount, and saving pushes one record per item. Meal-edit mode
  // starts with the meal's logged intakes already in the set, each carrying
  // the record it came from.
  const [picked, setPicked] = useState<PickedItem[]>(() =>
    (existingIntakes ?? []).map((r) => ({
      meal: r.meal,
      amountStr: String(r.amount),
      unit: r.unit || 'g',
      existingId: r.id,
      existingPayload: r,
    })),
  );
  // Existing records the user dropped from the prefilled set. They queue
  // here and are deleted only once every push of a save has landed, so a
  // failed save never removes entries that are still being worked on.
  const [removedRecords, setRemovedRecords] = useState<IntakePayload[]>([]);
  // The picked set's disclosure starts open — the first tap should show the
  // row landing — and folds away from its heading when the user wants the
  // search back, the recipe editor's ingredient-list pattern.
  const [pickedOpen, setPickedOpen] = useState(true);
  // Wide screens open the dialog into the two-pane split: the selection's
  // column sits beside the picker and never folds — its heading is a label,
  // not a toggle. Narrow screens stack and fold it from the heading.
  const wide = useIsWide();

  // The picked set's combined nutrition, aggregated the way a recipe's is:
  // each food's per-100 values scaled by its amount — the stored amounts
  // are already in base units, so no unit conversion happens, the same math
  // intakeTotals uses. A nutrient stays null when no picked food reported
  // it, so the totals never show a misleading 0 (the phone app's #1474
  // rule).
  const pickedNutrition = useMemo(() => {
    const rows = picked
      .map((p) => ({
        nutriments: p.meal.nutriments,
        convertedAmountG: parseNumInput(p.amountStr) ?? 0,
      }))
      .filter((r) => r.convertedAmountG > 0);
    return computeRecipeNutrition(rows);
  }, [picked]);

  // The full-nutrition modal, opened from the edit summary's ⓘ, a picked
  // row's ⓘ, or the dialog title's ⓘ (the whole selection). The amount is
  // whatever is typed in at that moment, so the modal's second column
  // matches the entry being built.
  const [nutrition, setNutrition] = useState<{
    meal: Meal;
    amount: number | null;
    unit: string;
  } | null>(null);
  // The selection's own full-nutrition modal, opened from the ⓘ beside the
  // dialog title — the recipe editor's pattern.
  const [pickedFacts, setPickedFacts] = useState(false);

  // Manual (custom-food) form state.
  const [mName, setMName] = useState('');
  const [mBrands, setMBrands] = useState('');
  const [mKcal, setMKcal] = useState('');
  const [mCarbs, setMCarbs] = useState('');
  const [mFat, setMFat] = useState('');
  const [mProtein, setMProtein] = useState('');
  const [mServing, setMServing] = useState('');

  async function save() {
    if (!meal) {
      setError('Choose a food first, or create a custom one.');
      return;
    }
    const amount = parseNumInput(amountStr);
    if (amount == null || amount <= 0) {
      setError('Enter an amount above zero.');
      return;
    }
    // Date-time strings without a timezone are parsed as local time, which
    // is exactly what the Dart-style wire timestamps expect.
    const when = new Date(`${date}T${time}:00`);
    if (Number.isNaN(when.getTime())) {
      setError('The date and time do not make sense.');
      return;
    }
    const payload: IntakePayload = {
      id: initial?.id ?? newRecordId(),
      unit,
      amount,
      type,
      meal,
      dateTime: toLocalIso(when),
    };
    setBusy(true);
    setError(null);
    try {
      await push('intake', payload.id, payload);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  /** Drop a picked row; a row that started as a logged record queues its
   * record for deletion once the save's pushes have landed. */
  function dropPicked(index: number) {
    const dropped = picked[index];
    if (dropped?.existingPayload) {
      const record = dropped.existingPayload;
      setRemovedRecords((prev) =>
        prev.some((r) => r.id === record.id) ? prev : [...prev, record],
      );
    }
    setPicked((prev) => prev.filter((_, j) => j !== index));
  }

  /** Toggle a food in the add-mode picked list; picking twice removes it. */
  function togglePicked(next: Meal) {
    const key = mealDedupeKey(next);
    if (key) {
      const i = picked.findIndex((p) => mealDedupeKey(p.meal) === key);
      if (i >= 0) {
        dropPicked(i);
        return;
      }
    }
    setPicked((prev) => [
      ...prev,
      { meal: next, amountStr: '100', unit: unitForMeal(next) },
    ]);
  }

  function updatePicked(index: number, patch: Partial<PickedItem>) {
    setPicked((prev) =>
      prev.map((p, i) => (i === index ? { ...p, ...patch } : p)),
    );
  }

  /**
   * Write the picked set: rows that started as logged records push back
   * onto their existing id (the upsert updates them in place, keeping the
   * moment they were logged), new foods get a fresh id and the editor's
   * date-time, and dropped records are deleted — but only after every push
   * has landed, so a failed save never leaves the diary half-edited. If a
   * push fails mid-way, the rows that already landed stay in the diary; the
   * unsent ones stay selected so a second press retries only those — never
   * duplicates.
   */
  async function saveAll() {
    if (picked.length === 0 && removedRecords.length === 0) return;
    const entries: { item: PickedItem; amount: number }[] = [];
    for (const p of picked) {
      const amount = parseNumInput(p.amountStr);
      if (amount == null || amount <= 0) {
        setError(`Enter an amount above zero for “${mealName(p.meal)}”.`);
        return;
      }
      entries.push({ item: p, amount });
    }
    // Date-time strings without a timezone are parsed as local time, which
    // is exactly what the Dart-style wire timestamps expect.
    const when = new Date(`${date}T${time}:00`);
    if (Number.isNaN(when.getTime())) {
      setError('The date and time do not make sense.');
      return;
    }
    setBusy(true);
    setError(null);
    const failed: string[] = [];
    const unsent: PickedItem[] = [];
    for (const { item, amount } of entries) {
      const payload: IntakePayload = {
        // A row that started life as a logged record keeps its id, so the
        // push updates it; foods added now get a fresh one.
        id: item.existingId ?? newRecordId(),
        unit: item.unit,
        amount,
        type,
        meal: item.meal,
        // Existing records keep the moment they were logged — the editor's
        // date and time only stamp the foods added now.
        dateTime: item.existingPayload?.dateTime ?? toLocalIso(when),
      };
      try {
        await push('intake', payload.id, payload);
      } catch (e) {
        failed.push(
          `${mealName(item.meal)}: ${e instanceof Error ? e.message : String(e)}`,
        );
        unsent.push(item);
      }
    }
    // The dropped records go only after every push landed, so retrying a
    // failed save can never delete entries that are still being edited.
    if (failed.length === 0 && removedRecords.length > 0) {
      const deleteFailed: string[] = [];
      for (const record of removedRecords) {
        try {
          await remove('intake', record.id, record);
        } catch (e) {
          deleteFailed.push(
            `${mealName(record.meal)}: ${
              e instanceof Error ? e.message : String(e)
            }`,
          );
        }
      }
      setBusy(false);
      if (deleteFailed.length === 0) {
        onClose();
        return;
      }
      setError(
        deleteFailed.length === 1
          ? `The meal is saved, but that entry could not be removed — ${deleteFailed[0]}. Press Save again to retry.`
          : `The meal is saved, but ${deleteFailed.length} entries could not be removed — ${deleteFailed.join('; ')}. Press Save again to retry.`,
      );
      return;
    }
    setBusy(false);
    if (failed.length === 0) {
      onClose();
      return;
    }
    setPicked(unsent);
    const retryLabel = mealEditing ? 'Save' : 'Add';
    setError(
      failed.length === 1
        ? `Could not add that food — ${failed[0]}. It is still selected; press ${retryLabel} again to retry.`
        : `Could not add ${failed.length} foods — ${failed.join('; ')}. They are still selected; press ${retryLabel} again to retry.`,
    );
  }

  async function deleteExisting() {
    if (!initial) return;
    const ok = await confirm(
      'Delete this entry?',
      'The phone removes it on its next sync.',
    );
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      await remove('intake', initial.id, initial);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function createCustom() {
    const kcal = parseNumInput(mKcal);
    if (!mName.trim() || kcal == null || kcal <= 0) {
      setError('A custom food needs a name and energy per 100 g.');
      return;
    }
    const custom = manualMeal({
      name: mName,
      brands: mBrands,
      kcal100: kcal,
      carbs100: parseNumInput(mCarbs),
      fat100: parseNumInput(mFat),
      protein100: parseNumInput(mProtein),
      servingQuantity: parseNumInput(mServing),
    });
    if (initial) {
      // Edit mode: the custom food replaces the record's meal.
      setMeal(custom);
    } else {
      // Add mode: it joins the picked list like any tapped food.
      setPicked((prev) => [
        ...prev,
        { meal: custom, amountStr: '100', unit: unitForMeal(custom) },
      ]);
    }
    setManual(false);
    setError(null);
  }

  // The custom-food form, shared by add and edit: in add mode "Use this
  // food" joins the picked list, in edit mode it replaces the record's meal.
  const customFoodForm = (
    <>
      <p className="muted small">
        A custom food lives only in your log — its numbers are yours to set.
      </p>
      <Field label="Name">
        <input
          type="text"
          value={mName}
          onChange={(e) => setMName(e.target.value)}
          placeholder="e.g. Grandma's soup"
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
          hint="Lets the app offer a serving unit for this food."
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
          onClick={createCustom}
        >
          Use this food
        </button>
      </div>
    </>
  );

  // Shared fields for both modes: which meal of the day, and when.
  const mealTypeField = (
    <div className="field">
      <label>Meal</label>
      <Segmented
        value={type}
        onChange={setType}
        ariaLabel="Meal type"
        options={INTAKE_TYPES.map((t) => ({
          value: t,
          label: t.charAt(0).toUpperCase() + t.slice(1),
        }))}
      />
    </div>
  );

  const dateTimeFields = (
    <div className="field-row">
      <Field label="Date">
        <DatePicker value={date} onChange={setDate} align="left" />
      </Field>
      <Field label="Time">
        <TimePicker value={time} onChange={setTime} align="left" />
      </Field>
    </div>
  );

  // The picked set's headline totals: the aggregated per-100 values spread
  // over the combined weight. A nutrient no picked food reported stays
  // null and reads as "—" instead of a fake 0 — the recipe editor's
  // totals pattern.
  const per100 = pickedNutrition.per100;
  const totalWeightG = pickedNutrition.totalWeightG;
  const pickedTotal = (v: number | null): number | null =>
    v == null ? null : (v * totalWeightG) / 100;
  const pickedTotals = {
    kcal: pickedTotal(per100.energyKcal100),
    carbs: pickedTotal(per100.carbohydrates100),
    fat: pickedTotal(per100.fat100),
    protein: pickedTotal(per100.proteins100),
  };
  // The selection's count with its running kcal — shared by the wide pane's
  // static heading and the narrow pane's fold toggle.
  const pickedCount = (
    <span className="muted small">
      ({picked.length}
      {pickedTotals.kcal != null
        ? ` · ${fmtKcal(pickedTotals.kcal)} kcal`
        : ''}
      )
    </span>
  );

  return (
    <Modal
      title={
        initial
          ? 'Edit intake'
          : mealEditing
            ? `Edit ${type.charAt(0).toUpperCase() + type.slice(1)}`
            : 'Add intake'
      }
      // Add mode only: the ⓘ beside the title opens the whole selection's
      // nutrition facts — the recipe editor's pattern. Edit mode's single
      // food carries its own ⓘ on its summary card instead.
      headerActions={
        initial ? undefined : (
          <button
            type="button"
            className="btn btn-sm btn-icon"
            onClick={() => setPickedFacts(true)}
            title="Full nutrition facts"
            aria-label="Nutrition facts for the selected foods"
            disabled={totalWeightG <= 0}
          >
            <InfoIcon width={15} height={15} />
          </button>
        )
      }
      onClose={onClose}
      // The add flow opens into the two-pane split on wide screens; the
      // single-record edit and the transient custom-food form keep the
      // compact dialog.
      className={initial || manual ? undefined : 'modal-split'}
    >
      {confirmDialog}
      {error ? <Banner kind="error">{error}</Banner> : null}

      {initial ? (
        // ---- Edit mode: one record, one food, exactly like before ----
        manual ? (
          customFoodForm
        ) : meal ? (
          <>
            <MealSummary
              meal={meal}
              onChange={() => {
                setMeal(null);
                setManual(false);
              }}
              onInfo={() =>
                setNutrition({ meal, amount: parseNumInput(amountStr), unit })
              }
            />
            {mealTypeField}
            {dateTimeFields}
            <div className="field-row-3">
              <Field
                label="Amount"
                hint="Base units — the phone reads this as grams or millilitres."
              >
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                />
              </Field>
              <Field label="Unit">
                <Segmented
                  value={unit}
                  onChange={setUnit}
                  ariaLabel="Unit"
                  options={BASE_UNITS.map((u) => ({ value: u, label: u }))}
                />
              </Field>
            </div>
          </>
        ) : (
          <>
            <MealPicker
              meals={knownMeals}
              onSelect={(m) => {
                setMeal(m);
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
          </>
        )
      ) : manual ? (
        // ---- Add mode, custom-food sub-state: single column, no split ----
        // The form is transient — "Use this food" joins the picked list and
        // returns to search — so it takes the full width on its own.
        customFoodForm
      ) : (
        // ---- Add mode: multi-select — tap foods, set each amount, save all ----
        // Two panes on wide screens: the shared fields and the search hold
        // the left, the selection and its totals the right — what's picked is
        // always in view, no scrolling past the picker. Narrow screens stack
        // the panes and the selection folds as before.
        <div className="editor-split">
          <div className="editor-main">
            {/* The shared fields come first and never move: the meal and
                the moment are set once, then the search stays put while
                foods are tapped in. */}
            {mealTypeField}
            {dateTimeFields}
            {picked.length === 0 ? (
              <p className="muted small picked-intro">
                Tap foods to select them — each one becomes its own intake
                with the amount you set.
              </p>
            ) : null}
            <MealPicker
              meals={knownMeals}
              multi
              picked={picked.map((p) => p.meal)}
              onToggle={togglePicked}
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
          {/* The selection collects in its own column beside the picker: the
              heading keeps the running kcal in view even folded away, the
              tray inside scrolls in place when it grows long, and the totals
              sit beneath — all without scrolling past the search. Narrow
              screens stack the column under the picker and fold it from its
              heading, the recipe editor's ingredient-list pattern. */}
          <aside className="editor-side">
            {picked.length > 0 ? (
              <>
                {wide ? (
                  // Wide pane: the heading is a label, not a toggle — the
                  // column never folds, so no chevron and no click target.
                  <div className="side-heading">
                    <span className="row-name">Picked foods</span>
                    {pickedCount}
                  </div>
                ) : (
                  <button
                    type="button"
                    className="row-expand picked-toggle"
                    aria-expanded={pickedOpen}
                    onClick={() => setPickedOpen((v) => !v)}
                  >
                    <ChevronDownIcon width={14} height={14} />
                    <span className="row-name">Picked foods</span>
                    {pickedCount}
                  </button>
                )}
                {(wide || pickedOpen) ? (
                  <div className="side-fold">
                    <div className="picked-tray">
                      {picked.map((p, i) => (
                        <div
                          className="picked-row"
                          key={`${mealDedupeKey(p.meal)}-${i}`}
                        >
                          {/* Food line, controls, and remove: the wide pane
                              stacks them on two lines (CSS grid), the narrow
                              row keeps them on one (flex). */}
                          <div className="picked-food">
                            <MealLine
                              meal={p.meal}
                              // The chips follow the typed amount: per-100 g
                              // until a valid quantity lands, then that
                              // portion's macros.
                              amount={parseNumInput(p.amountStr)}
                            />
                          </div>
                          <div className="picked-controls">
                            <input
                              className="picked-amount"
                              type="number"
                              min="0"
                              step="any"
                              value={p.amountStr}
                              onChange={(e) =>
                                updatePicked(i, { amountStr: e.target.value })
                              }
                              aria-label={`Amount of ${mealName(p.meal)}`}
                            />
                            <Segmented
                              compact
                              value={p.unit}
                              onChange={(u) => updatePicked(i, { unit: u })}
                              ariaLabel={`Unit for ${mealName(p.meal)}`}
                              options={BASE_UNITS.map((u) => ({ value: u, label: u }))}
                            />
                            <button
                              type="button"
                              className="btn btn-sm btn-icon"
                              aria-label={`Nutrition facts for ${mealName(p.meal)}`}
                              title="Full nutrition facts"
                              onClick={() =>
                                setNutrition({
                                  meal: p.meal,
                                  amount: parseNumInput(p.amountStr),
                                  unit: p.unit,
                                })
                              }
                            >
                              <InfoIcon width={15} height={15} />
                            </button>
                          </div>
                          <button
                            type="button"
                            className="picked-remove"
                            aria-label={`Remove ${mealName(p.meal)}`}
                            title={`Remove ${mealName(p.meal)}`}
                            onClick={() => dropPicked(i)}
                          >
                            <CloseIcon width={14} height={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                    <p className="muted small picked-hint">
                      Each food keeps its own amount, in base units — the phone
                      reads them as grams or millilitres.
                    </p>
                    {/* The running total over everything picked, the diary day
                        totals' pattern — energy headlined, macros beside it. A
                        nutrient no picked food reported reads "—". */}
                    {totalWeightG > 0 ? (
                      <div className="totals">
                        <div className="total-item is-primary">
                          <div className="label">Energy</div>
                          <div className="value">
                            {pickedTotals.kcal != null
                              ? fmtKcal(pickedTotals.kcal)
                              : '—'}{' '}
                            <small>kcal</small>
                          </div>
                        </div>
                        <div className="total-item">
                          <div className="label">Carbs</div>
                          <div className="value">
                            {pickedTotals.carbs != null
                              ? fmtNum(pickedTotals.carbs)
                              : '—'}{' '}
                            <small>g</small>
                          </div>
                        </div>
                        <div className="total-item">
                          <div className="label">Fat</div>
                          <div className="value">
                            {pickedTotals.fat != null ? fmtNum(pickedTotals.fat) : '—'}{' '}
                            <small>g</small>
                          </div>
                        </div>
                        <div className="total-item">
                          <div className="label">Protein</div>
                          <div className="value">
                            {pickedTotals.protein != null
                              ? fmtNum(pickedTotals.protein)
                              : '—'}{' '}
                            <small>g</small>
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : (
              <p className="muted small side-empty">
                Foods you tap collect here — each one keeps its own amount, and
                the selection's totals gather beneath them.
              </p>
            )}
          </aside>
        </div>
      )}

      {initial ? (
        meal ? (
          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => void deleteExisting()}
              disabled={busy}
              style={{ marginRight: 'auto' }}
            >
              Delete
            </button>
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
              {busy ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        ) : null
      ) : (
        <div className="modal-actions">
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
            onClick={() => void saveAll()}
            // Meal-edit mode also saves with an empty picked set: that's how
            // the user commits removing every entry of the meal.
            disabled={busy || (picked.length === 0 && removedRecords.length === 0)}
          >
            {busy
              ? 'Saving…'
              : mealEditing
                ? 'Save meal'
                : picked.length > 0
                  ? `Add ${picked.length} intake${picked.length === 1 ? '' : 's'}`
                  : 'Add intake'}
          </button>
        </div>
      )}

      {nutrition ? (
        <NutritionModal
          title={mealName(nutrition.meal)}
          meal={nutrition.meal}
          nutriments={nutrition.meal.nutriments}
          columns={
            nutrition.amount != null && nutrition.amount > 0
              ? [
                  { label: 'Per 100 g/ml', scale: 1 },
                  {
                    // The second column is what this entry will log, so
                    // per-100 values scale by amount / 100 — the same math
                    // the diary rows use.
                    label: `${fmtNum(nutrition.amount)} ${nutrition.unit}`,
                    scale: nutrition.amount / 100,
                    hero: true,
                  },
                ]
              : [{ label: 'Per 100 g/ml', scale: 1 }]
          }
          onClose={() => setNutrition(null)}
        />
      ) : null}

      {pickedFacts ? (
        <NutritionModal
          title="Selected foods"
          nutriments={per100}
          columns={[
            { label: 'Per 100 g/ml', scale: 1 },
            {
              // What the whole selection will log: the aggregated per-100
              // values spread over the combined weight, so this column
              // holds each nutrient's total across the picked foods.
              label: 'Selection total',
              scale: totalWeightG / 100,
              hero: true,
            },
          ]}
          onClose={() => setPickedFacts(false)}
        />
      ) : null}
    </Modal>
  );
}