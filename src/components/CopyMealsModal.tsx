import { useState } from 'react';
import { useStore } from '../state/store';
import { DatePicker } from './DatePicker';
import { TimePicker } from './TimePicker';
import { Banner, Field, Modal, Segmented, TotalItem } from './ui';
import { fmtKcal, fmtNum } from '../lib/format';
import { intakeTotals, sumTotals } from '../lib/totals';
import { messageOf } from '../lib/errors';
import { useSaveAction } from '../lib/useSaveAction';
import { MealThumb } from './MealPicker';
import { MealTypeIcon } from './icons';
import {
  INTAKE_LABELS,
  INTAKE_TYPES,
  mealName,
  newRecordId,
  parseLocalDateTime,
  toLocalIso,
  type IntakePayload,
  type IntakeType,
} from '../lib/protocol';

/**
 * Copies one or more diary entries onto another meal of the day, another
 * day, or both. Each food is pushed as a fresh intake record — the same meal
 * snapshot, amount and unit, a new id and the chosen moment — so the copies
 * stay individual diary entries (never one combined row) and the phone picks
 * them up on its next sync like any other intake.
 *
 * Saving follows the intake editor's retry pattern: entries that landed are
 * dropped from the list, and only the ones that failed stay for a second
 * press — a retry never duplicates what already synced.
 */
export function CopyMealsModal({
  intakes,
  onClose,
}: {
  /** The diary entries to copy — a whole meal section. */
  intakes: IntakePayload[];
  onClose: () => void;
}) {
  const { push } = useStore();

  // The defaults mirror the source entries — the first record's meal, day and
  // time — so "lunch → dinner" is one tap while everything else stays put.
  const [type, setType] = useState<IntakeType>(intakes[0]?.type ?? 'lunch');
  const [date, setDate] = useState(intakes[0]?.dateTime.slice(0, 10) ?? '');
  const [time, setTime] = useState(intakes[0]?.dateTime.slice(11, 16) ?? '');
  // What is left to copy: every entry until a save runs, then only the ones
  // whose push failed, so a retry sends exactly those and nothing twice.
  const [pending, setPending] = useState(intakes);
  const { busy, error, setError, run } = useSaveAction();

  // The set's headline kcal, with the rows' reported-only rule: "—" when no
  // food reported energy, never a misleading 0 (the phone app's #1474 rule).
  // Tracked over what is left to copy, so it always matches the list below.
  const energyReported = pending.some(
    (i) => i.meal.nutriments.energyKcal100 != null,
  );
  const totalKcal = sumTotals(pending.map(intakeTotals)).kcal;

  async function save() {
    // Date-time strings without a timezone are parsed as local time, which
    // is exactly what the Dart-style wire timestamps expect.
    const when = parseLocalDateTime(date, time);
    if (!when) {
      setError('The date and time do not make sense.');
      return;
    }
    await run(async () => {
      const failed: { source: IntakePayload; message: string }[] = [];
      for (const source of pending) {
        const payload: IntakePayload = {
          id: newRecordId(),
          unit: source.unit,
          amount: source.amount,
          type,
          meal: source.meal,
          dateTime: toLocalIso(when),
        };
        try {
          await push('intake', payload.id, payload);
        } catch (e) {
          failed.push({ source, message: messageOf(e) });
        }
      }
      if (failed.length === 0) {
        onClose();
        return;
      }
      // The entries that landed leave the list; the failed ones stay selected
      // so a second press retries only those — and each one says what the
      // server said, the way the intake editor's save does.
      setPending(failed.map((f) => f.source));
      setError(
        failed.length === 1
          ? `Could not copy “${mealName(failed[0].source.meal)}” — ${failed[0].message}. Press Copy again to retry.`
          : `Could not copy ${failed.length} entries — ${failed
              .map((f) => `${mealName(f.source.meal)}: ${f.message}`)
              .join('; ')}. Press Copy again to retry them.`,
      );
    });
  }

  return (
    <Modal
      title={
        intakes.length === 1 ? 'Copy entry' : `Copy ${intakes.length} entries`
      }
      onClose={onClose}
      // Enter runs the copy — the retry pattern stays the same: failed
      // entries stay selected for a second press.
      onSubmit={busy ? undefined : save}
      submitHint="↵ copy · esc close"
    >
      {error ? <Banner kind="error">{error}</Banner> : null}

      {/* Where the copies land: which meal of the day, and when. Defaults are
          the source entries', so moving a meal to another slot is one tap. */}
      <div className="field">
        <label>Meal</label>
        <Segmented
          value={type}
          onChange={setType}
          ariaLabel="Meal type"
          options={INTAKE_TYPES.map((t) => ({
            value: t,
            label: INTAKE_LABELS[t],
          }))}
        />
      </div>
      <div className="field-row">
        <Field label="Date">
          <DatePicker value={date} onChange={setDate} align="left" />
        </Field>
        <Field label="Time">
          <TimePicker value={time} onChange={setTime} align="left" />
        </Field>
      </div>

      {/* What is being copied: the diary rows' own shape, amounts and units
          verbatim — copies are fresh records of the very same foods. */}
      <div className="field">
        <label>Foods</label>
        <div className="card">
          {pending.map((source) => {
            const t = intakeTotals(source);
            const unitLabel = source.meal.mealUnit ?? 'g/ml';
            return (
              <div className="row-item" key={source.id}>
                {/* The diary rows' own picture treatment: photo, emoji,
                    or the meal-type icon — the same tile, the same rule. */}
                <MealThumb
                  meal={source.meal}
                  className="thumb"
                  emojiClassName="thumb thumb-emoji"
                  fallback={
                    <span className="thumb thumb-icon" aria-hidden="true">
                      <MealTypeIcon type={source.type} />
                    </span>
                  }
                />
                <div className="row-main">
                  <div className="row-title">{mealName(source.meal)}</div>
                  <div className="row-sub">
                    {fmtNum(source.amount)} {unitLabel}
                  </div>
                </div>
                <div className="row-value">
                  {fmtKcal(t.kcal)} <span className="unit">kcal</span>
                </div>
              </div>
            );
          })}
        </div>
        <div className="totals">
          <TotalItem
            label="Energy"
            value={energyReported ? fmtKcal(totalKcal) : '—'}
            unit="kcal"
            primary
          />
        </div>
      </div>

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
          {busy
            ? 'Copying…'
            : `Copy ${pending.length} intake${pending.length === 1 ? '' : 's'}`}
        </button>
      </div>
    </Modal>
  );
}