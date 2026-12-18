import { useState } from 'react';
import { manualMeal } from '../lib/meals';
import { parseNumInput } from '../lib/format';
import type { Meal } from '../lib/protocol';
import { ClearableInput, Field } from './ui';

/**
 * The custom-food form, shared by the intake and recipe editors: a hand-typed
 * food that lives only in the user's log. Validation runs here — a name and
 * an energy per 100 g are the minimum — and the built snapshot goes to
 * `onUse`; `onBack` returns to the picker, `onError` surfaces the validation
 * message in the hosting dialog's banner.
 */
export function CustomFoodForm({
  onUse,
  onBack,
  onError,
}: {
  /** The meal the form built; the caller decides where it lands. */
  onUse: (meal: Meal) => void;
  /** Leave the form and return to the picker. */
  onBack: () => void;
  /** Show the validation failure (the dialog's error banner). */
  onError: (message: string) => void;
}) {
  const [mName, setMName] = useState('');
  const [mBrands, setMBrands] = useState('');
  const [mKcal, setMKcal] = useState('');
  const [mCarbs, setMCarbs] = useState('');
  const [mFat, setMFat] = useState('');
  const [mProtein, setMProtein] = useState('');
  const [mServing, setMServing] = useState('');

  function submitFood() {
    const kcal = parseNumInput(mKcal);
    if (!mName.trim() || kcal == null || kcal <= 0) {
      onError('A custom food needs a name and energy per 100 g.');
      return;
    }
    onUse(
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
  }

  return (
    // A real form: Enter in any field submits it — the same "type, press
    // Enter" flow the dialog's Enter handler gives the other editors.
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submitFood();
      }}
    >
      <p className="muted small">
        A custom food lives only in your log — its numbers are yours to set.
      </p>
      <Field label="Name">
        <ClearableInput
          type="text"
          value={mName}
          onChange={(e) => setMName(e.target.value)}
          placeholder="e.g. Grandma's soup"
          autoFocus
        />
      </Field>
      <div className="field-row">
        <Field label="Brand (optional)">
          <ClearableInput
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
        <button type="button" className="btn btn-ghost" onClick={onBack}>
          Back to search
        </button>
        <button type="submit" className="btn btn-primary">
          Use this food
        </button>
      </div>
    </form>
  );
}
