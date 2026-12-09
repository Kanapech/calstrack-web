import { useState } from 'react';
import { useStore } from '../state/store';
import { Banner, Field, Modal, Segmented } from './ui';
import { parseNumInput } from '../lib/format';
import {
  GOALS_PAYLOAD_VERSION,
  type GoalsPayload,
  type WeightGoal,
} from '../lib/protocol';
import type { GoalsRecord } from '../lib/records';

/** The meal-share keys, in the order the phone app lists them. */
const MEAL_KEYS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;

/** The ranges the phone's Settings dialogs enforce (see the app's
 * GoalSettingsBackup); the editor rejects what they would reject. */
const MIN_KCAL_ADJUSTMENT = -1000;
const MAX_KCAL_ADJUSTMENT = 1000;
const MACRO_SUM_TOLERANCE = 5; // percentage points around 100
const SHARE_SUM_TOLERANCE = 2; // the app's tolerance around 100
const MIN_WATER_GOAL_ML = 100;
const MAX_WATER_GOAL_ML = 10000;

/** A stored fraction (0..1) as the percentage the input shows, or ''. */
function fracToPctStr(f: number | null): string {
  return f == null ? '' : String(Math.round(f * 1000) / 10);
}

/**
 * Edit modal for the profile's goals record — the one `goals:<profileId>`
 * row the phone created. There is exactly one such record per profile and
 * this app never mints its key, so the editor always edits an existing
 * record; saving pushes the whole payload back under its record id and the
 * phone applies it on its next sync (last-write-wins on updated_at).
 */
export function GoalsEditor({
  record,
  onClose,
}: {
  record: GoalsRecord;
  onClose: () => void;
}) {
  const { push } = useStore();
  const initial = record.payload;

  const [goal, setGoal] = useState<WeightGoal>(initial.weightGoal);
  const [weeklyStr, setWeeklyStr] = useState(
    initial.weeklyWeightGoalKg == null ? '' : String(initial.weeklyWeightGoalKg),
  );
  const [targetStr, setTargetStr] = useState(
    initial.targetWeightKg == null ? '' : String(initial.targetWeightKg),
  );
  const [taper, setTaper] = useState(initial.caloriesTaperEnabled);
  const [kcalStr, setKcalStr] = useState(
    initial.kcalAdjustment == null ? '' : String(initial.kcalAdjustment),
  );
  const [carbStr, setCarbStr] = useState(fracToPctStr(initial.carbGoalPct));
  const [proteinStr, setProteinStr] = useState(
    fracToPctStr(initial.proteinGoalPct),
  );
  const [fatStr, setFatStr] = useState(fracToPctStr(initial.fatGoalPct));
  const [shares, setShares] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const key of MEAL_KEYS) {
      const v = initial.mealKcalSharesPct?.[key];
      out[key] = v == null ? '' : String(v);
    }
    return out;
  });
  const [waterStr, setWaterStr] = useState(
    initial.dailyWaterGoalMl == null ? '' : String(initial.dailyWaterGoalMl),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Parses one optional number field: empty → null, else the value within
   * [min, max]; returns the error string for an out-of-range entry. */
  function optionalNum(
    raw: string,
    label: string,
    min: number,
    max: number,
  ): { value: number | null; error: string | null } {
    const trimmed = raw.trim();
    if (!trimmed) return { value: null, error: null };
    const n = parseNumInput(trimmed);
    if (n == null) return { value: null, error: `${label} is not a number.` };
    if (n < min || n > max) {
      return {
        value: null,
        error: `${label} must be between ${min} and ${max}.`,
      };
    }
    return { value: n, error: null };
  }

  /** The macro split as stored fractions, or an error. All three or none. */
  function macroFractions(): {
    carbs: number | null;
    protein: number | null;
    fat: number | null;
    error: string | null;
  } {
    const entries: [string, string][] = [
      ['Carbs', carbStr],
      ['Protein', proteinStr],
      ['Fat', fatStr],
    ];
    const filled = entries.filter(([, s]) => s.trim() !== '');
    if (filled.length === 0) {
      return { carbs: null, protein: null, fat: null, error: null };
    }
    if (filled.length < 3) {
      return {
        carbs: null,
        protein: null,
        fat: null,
        error: 'The macro split needs all three — carbs, protein and fat.',
      };
    }
    const pcts: number[] = [];
    for (const [label, s] of entries) {
      const parsed = optionalNum(s, label, 0, 100);
      if (parsed.error) {
        return { carbs: null, protein: null, fat: null, error: parsed.error };
      }
      pcts.push(parsed.value as number);
    }
    const sum = pcts[0] + pcts[1] + pcts[2];
    if (Math.abs(sum - 100) > MACRO_SUM_TOLERANCE) {
      return {
        carbs: null,
        protein: null,
        fat: null,
        error: `The macro split adds up to ${Math.round(sum)}%, not 100%.`,
      };
    }
    return {
      carbs: pcts[0] / 100,
      protein: pcts[1] / 100,
      fat: pcts[2] / 100,
      error: null,
    };
  }

  /** The meal shares as stored whole percentages, or an error. All four or
   * none — the phone app requires every meal key when the map is set. */
  function mealSharePcts(): {
    shares: Record<string, number> | null;
    error: string | null;
  } {
    const filled = MEAL_KEYS.filter((k) => shares[k].trim() !== '');
    if (filled.length === 0) return { shares: null, error: null };
    if (filled.length < MEAL_KEYS.length) {
      return {
        shares: null,
        error: 'The meal shares need all four meals — breakfast through snack.',
      };
    }
    const values: number[] = [];
    for (const key of MEAL_KEYS) {
      const parsed = optionalNum(
        shares[key],
        key.charAt(0).toUpperCase() + key.slice(1),
        0,
        100,
      );
      if (parsed.error) return { shares: null, error: parsed.error };
      values.push(Math.round(parsed.value as number));
    }
    const sum = values.reduce((a, b) => a + b, 0);
    if (Math.abs(sum - 100) > SHARE_SUM_TOLERANCE) {
      return {
        shares: null,
        error: `The meal shares add up to ${sum}%, not 100%.`,
      };
    }
    const out: Record<string, number> = {};
    MEAL_KEYS.forEach((key, i) => {
      out[key] = values[i];
    });
    return { shares: out, error: null };
  }

  async function save() {
    setError(null);
    const weekly = optionalNum(weeklyStr, 'Weekly weight change', -10, 10);
    if (weekly.error) return setError(weekly.error);
    const target = optionalNum(targetStr, 'Target weight', 1, 500);
    if (target.error) return setError(target.error);
    const kcal = optionalNum(
      kcalStr,
      'Kcal adjustment',
      MIN_KCAL_ADJUSTMENT,
      MAX_KCAL_ADJUSTMENT,
    );
    if (kcal.error) return setError(kcal.error);
    const macros = macroFractions();
    if (macros.error) return setError(macros.error);
    const mealShares = mealSharePcts();
    if (mealShares.error) return setError(mealShares.error);
    const water = optionalNum(
      waterStr,
      'Daily water goal',
      MIN_WATER_GOAL_ML,
      MAX_WATER_GOAL_ML,
    );
    if (water.error) return setError(water.error);

    const payload: GoalsPayload = {
      version: GOALS_PAYLOAD_VERSION,
      weightGoal: goal,
      weeklyWeightGoalKg: weekly.value,
      targetWeightKg: target.value,
      caloriesTaperEnabled: taper,
      kcalAdjustment: kcal.value,
      carbGoalPct: macros.carbs,
      proteinGoalPct: macros.protein,
      fatGoalPct: macros.fat,
      mealKcalSharesPct: mealShares.shares,
      dailyWaterGoalMl:
        water.value == null ? null : Math.round(water.value),
      // The kcal-goal snapshot is derived, not editable — carry the
      // phone's last one through so the page keeps showing it after the
      // edit. The phone re-derives its own on the next sync.
      kcalGoal: initial.kcalGoal,
    };
    setBusy(true);
    try {
      await push('goals', record.recordId, payload);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Edit goals" onClose={onClose}>
      {error ? <Banner kind="error">{error}</Banner> : null}
      <Banner kind="info">
        Changes sync to the phone on its next sync — the phone's own goal
        edits win if it saved later.
      </Banner>
      <Field label="Weight goal">
        <Segmented
          value={goal}
          options={[
            { value: 'loseWeight', label: 'Lose' },
            { value: 'maintainWeight', label: 'Maintain' },
            { value: 'gainWeight', label: 'Gain' },
          ]}
          onChange={setGoal}
          ariaLabel="Weight goal"
        />
      </Field>
      <Field
        label="Weekly weight change, kg"
        hint="Signed kg per week, negative to lose. Empty = none set."
      >
        <input
          type="number"
          step="any"
          value={weeklyStr}
          onChange={(e) => setWeeklyStr(e.target.value)}
          placeholder="e.g. -0.5"
        />
      </Field>
      <Field label="Target weight, kg" hint="Empty = no target set.">
        <input
          type="number"
          min="0"
          step="any"
          value={targetStr}
          onChange={(e) => setTargetStr(e.target.value)}
          placeholder="e.g. 75"
        />
      </Field>
      <Field
        label="Calorie taper"
        hint="Tapers the kcal goal toward the target as weight drops."
      >
        <Segmented
          value={taper ? 'on' : 'off'}
          options={[
            { value: 'on', label: 'On' },
            { value: 'off', label: 'Off' },
          ]}
          onChange={(v) => setTaper(v === 'on')}
          ariaLabel="Calorie taper"
        />
      </Field>
      <Field
        label="Kcal adjustment"
        hint="Added to (or subtracted from) the daily goal, -1000..1000. Empty = the app default."
      >
        <input
          type="number"
          step="any"
          value={kcalStr}
          onChange={(e) => setKcalStr(e.target.value)}
          placeholder="e.g. -300"
        />
      </Field>
      <Field
        label="Macro split, %"
        hint="All three or none, adding up to 100. Empty = the app default."
      >
        <div
          className="field-row"
          style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}
        >
          <input
            type="number"
            min="0"
            max="100"
            step="any"
            value={carbStr}
            onChange={(e) => setCarbStr(e.target.value)}
            placeholder="Carbs"
            aria-label="Carbs percent"
          />
          <input
            type="number"
            min="0"
            max="100"
            step="any"
            value={proteinStr}
            onChange={(e) => setProteinStr(e.target.value)}
            placeholder="Protein"
            aria-label="Protein percent"
          />
          <input
            type="number"
            min="0"
            max="100"
            step="any"
            value={fatStr}
            onChange={(e) => setFatStr(e.target.value)}
            placeholder="Fat"
            aria-label="Fat percent"
          />
        </div>
      </Field>
      <Field
        label="Meal kcal shares, %"
        hint="All four or none, adding up to 100. Empty = the app default."
      >
        <div className="field-row">
          {MEAL_KEYS.map((key) => (
            <input
              key={key}
              type="number"
              min="0"
              max="100"
              step="1"
              value={shares[key]}
              onChange={(e) =>
                setShares((prev) => ({ ...prev, [key]: e.target.value }))
              }
              placeholder={key.charAt(0).toUpperCase() + key.slice(1)}
              aria-label={`${key} percent`}
            />
          ))}
        </div>
      </Field>
      <Field
        label="Daily water goal, ml"
        hint="100..10000. Empty = the app default."
      >
        <input
          type="number"
          min={MIN_WATER_GOAL_ML}
          max={MAX_WATER_GOAL_ML}
          step="1"
          value={waterStr}
          onChange={(e) => setWaterStr(e.target.value)}
          placeholder="e.g. 2000"
        />
      </Field>
      <div className="modal-actions">
        <button type="button" className="btn" onClick={onClose} disabled={busy}>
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
    </Modal>
  );
}