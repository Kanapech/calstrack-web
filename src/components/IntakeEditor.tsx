import { useState } from 'react';
import { useStore } from '../state/store';
import { MealLine, MealPicker, MealSummary } from './MealPicker';
import { DatePicker } from './DatePicker';
import { TimePicker } from './TimePicker';
import { useConfirm } from './ConfirmDialog';
import { Banner, Field, Modal, Segmented } from './ui';
import { CloseIcon, InfoIcon, PlusIcon } from './icons';
import { NutritionModal } from './NutritionModal';
import { manualMeal, mealDedupeKey } from '../lib/meals';
import { fmtNum, parseNumInput } from '../lib/format';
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
 * Adding supports multi-select: foods are tapped into a picked list, each
 * gets its own amount, and saving writes one intake record per food. Editing
 * stays single-record, exactly like before.
 */
export function IntakeEditor({
  initial,
  initialType,
  knownMeals,
  onClose,
}: {
  /** Existing record when editing; null when adding. */
  initial: IntakePayload | null;
  initialType: IntakeType;
  knownMeals: Meal[];
  onClose: () => void;
}) {
  const { push, remove } = useStore();

  const [meal, setMeal] = useState<Meal | null>(initial?.meal ?? null);
  const [manual, setManual] = useState(false);
  const [type, setType] = useState<IntakeType>(initial?.type ?? initialType);
  const [date, setDate] = useState(
    initial ? initial.dateTime.slice(0, 10) : localDayKey(new Date()),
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
  // its own amount, and saving pushes one record per item.
  const [picked, setPicked] = useState<PickedItem[]>([]);

  // The full-nutrition modal, opened from the edit summary's ⓘ or a picked
  // row's ⓘ. The amount is whatever is typed in at that moment, so the
  // modal's second column matches the entry being built.
  const [nutrition, setNutrition] = useState<{
    meal: Meal;
    amount: number | null;
    unit: string;
  } | null>(null);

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

  /** Toggle a food in the add-mode picked list; picking twice removes it. */
  function togglePicked(next: Meal) {
    const key = mealDedupeKey(next);
    setPicked((prev) => {
      if (key) {
        const i = prev.findIndex((p) => mealDedupeKey(p.meal) === key);
        if (i >= 0) return prev.filter((_, j) => j !== i);
      }
      return [
        ...prev,
        { meal: next, amountStr: '100', unit: unitForMeal(next) },
      ];
    });
  }

  function updatePicked(index: number, patch: Partial<PickedItem>) {
    setPicked((prev) =>
      prev.map((p, i) => (i === index ? { ...p, ...patch } : p)),
    );
  }

  /**
   * Write every picked food as its own intake, sharing the meal type and
   * date-time. If a push fails mid-way, the rows that already landed stay in
   * the diary; the unsent ones stay selected so a second press retries only
   * those — never duplicates.
   */
  async function saveAll() {
    if (picked.length === 0) return;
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
        id: newRecordId(),
        unit: item.unit,
        amount,
        type,
        meal: item.meal,
        dateTime: toLocalIso(when),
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
    setBusy(false);
    if (failed.length === 0) {
      onClose();
      return;
    }
    setPicked(unsent);
    setError(
      failed.length === 1
        ? `Could not add that food — ${failed[0]}. It is still selected; press Add again to retry.`
        : `Could not add ${failed.length} foods — ${failed.join('; ')}. They are still selected; press Add again to retry.`,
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

  return (
    <Modal title={initial ? 'Edit intake' : 'Add intake'} onClose={onClose}>
      {confirmDialog}
      {error ? <Banner kind="error">{error}</Banner> : null}

      {manual ? (
        customFoodForm
      ) : initial ? (
        // ---- Edit mode: one record, one food, exactly as before ----
        meal ? (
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
      ) : (
        // ---- Add mode: multi-select — tap foods, set each amount, save all ----
        <>
          {picked.length > 0 ? (
            <>
              <div className="picked-tray">
                {picked.map((p, i) => (
                  <div
                    className="picked-row"
                    key={`${mealDedupeKey(p.meal)}-${i}`}
                  >
                    <MealLine
                      meal={p.meal}
                      // The chips follow the typed amount: per-100 g until
                      // a valid quantity lands, then that portion's macros.
                      amount={parseNumInput(p.amountStr)}
                    />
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
                    <button
                      type="button"
                      className="picked-remove"
                      aria-label={`Remove ${mealName(p.meal)}`}
                      title={`Remove ${mealName(p.meal)}`}
                      onClick={() =>
                        setPicked((prev) => prev.filter((_, j) => j !== i))
                      }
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
              {mealTypeField}
              {dateTimeFields}
            </>
          ) : (
            <p className="muted small picked-intro">
              Tap foods to select them — each one becomes its own intake with
              the amount you set.
            </p>
          )}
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
        </>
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
            disabled={busy || picked.length === 0}
          >
            {busy
              ? 'Saving…'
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
    </Modal>
  );
}