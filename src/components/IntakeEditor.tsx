import { useState } from 'react';
import { useStore } from '../state/store';
import { MealPicker, MealSummary } from './MealPicker';
import { Banner, Field, Modal } from './ui';
import { manualMeal } from '../lib/meals';
import { parseNumInput } from '../lib/format';
import {
  INTAKE_TYPES,
  localDayKey,
  toLocalIso,
  type IntakePayload,
  type IntakeType,
  type Meal,
} from '../lib/protocol';

/** The app stores amounts in base units; these are the only labels offered. */
const BASE_UNITS = ['g', 'ml', 'g/ml'] as const;

function randomId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function nowTime(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes(),
  ).padStart(2, '0')}`;
}

function defaultUnitFor(
  meal: Meal | null,
  existing: IntakePayload | null,
): string {
  if (existing) return existing.unit || 'g';
  const u = meal?.mealUnit;
  return u === 'ml' || u === 'g/ml' ? u : 'g';
}

/**
 * Add-or-edit modal for one intake. Amounts are always entered in base
 * units (g / ml), matching how the app stores them — the record's `unit`
 * field is only a display label.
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
      id: initial?.id ?? randomId(),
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

  async function deleteExisting() {
    if (!initial) return;
    if (
      !window.confirm(
        'Delete this entry? The phone removes it on its next sync.',
      )
    ) {
      return;
    }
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
    setMeal(
      manualMeal({
        name: mName,
        brands: mBrands,
        kcal100: kcal,
        carbs100: parseNumInput(mCarbs),
        fat100: parseNumInput(mFat),
        protein100: parseNumInput(mProtein),
        servingQuantity: parseNumInput(mServing),
      }),
    );
    setManual(false);
    setError(null);
  }

  return (
    <Modal title={initial ? 'Edit intake' : 'Add intake'} onClose={onClose}>
      {error ? <Banner kind="error">{error}</Banner> : null}

      {meal ? (
        <>
          <MealSummary
            meal={meal}
            onChange={() => {
              setMeal(null);
              setManual(false);
            }}
          />
          <div className="field">
            <label>Meal</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as IntakeType)}
            >
              {INTAKE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t.charAt(0).toUpperCase() + t.slice(1)}
                </option>
              ))}
            </select>
          </div>
          <div className="field-row">
            <Field label="Date">
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </Field>
            <Field label="Time">
              <input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
            </Field>
          </div>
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
              <select value={unit} onChange={(e) => setUnit(e.target.value)}>
                {BASE_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        </>
      ) : manual ? (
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
            className="btn btn-sm"
            style={{ marginTop: 10 }}
            onClick={() => setManual(true)}
          >
            + Custom food
          </button>
        </>
      )}

      {meal ? (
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
            {busy ? 'Saving…' : initial ? 'Save changes' : 'Add intake'}
          </button>
        </div>
      ) : null}
    </Modal>
  );
}