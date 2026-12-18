import { useState } from 'react';
import { useStore } from '../state/store';
import { Banner, ClearableInput, Field, Modal } from './ui';
import { DatePicker } from './DatePicker';
import { parseNumInput } from '../lib/format';
import { useSaveAction } from '../lib/useSaveAction';
import {
  CUSTOM_ACTIVITY_CODE,
  localDayKey,
  newRecordId,
  toLocalIso,
  type ActivityPayload,
  type PhysicalActivity,
} from '../lib/protocol';

/**
 * Add-or-edit modal for a Custom (code 99999) activity — the "log kcal
 * directly" entry the app's quick-add creates. Compendium activities are
 * read-only here; the page only offers them for deletion.
 *
 * Wire shape mirrors the app: duration is meaningless for custom entries
 * (stored as whatever was typed, usually 0), the entered kcal rides in
 * both `userKcal` and `burnedKcal`, and the activity's timestamp is noon
 * on the chosen day — safely inside any day-boundary offset the user may
 * have configured on the phone.
 */
export function ActivityEditor({
  initial,
  initialDay,
  onClose,
}: {
  initial: ActivityPayload | null;
  /** Day currently in view; new entries default to it. */
  initialDay?: string;
  onClose: () => void;
}) {
  const { push } = useStore();
  const isCustom =
    initial == null ||
    initial.physicalActivityDBO.code === CUSTOM_ACTIVITY_CODE;

  const [name, setName] = useState(() => {
    const s = initial?.physicalActivityDBO.specificActivity?.trim() ?? '';
    return s && s !== 'custom' ? s : '';
  });
  const [date, setDate] = useState(
    initial
      ? initial.date.slice(0, 10)
      : (initialDay ?? localDayKey(new Date())),
  );
  const [kcalStr, setKcalStr] = useState(
    initial ? String(initial.userKcal ?? initial.burnedKcal) : '',
  );
  const [durationStr, setDurationStr] = useState(
    initial && initial.duration > 0 ? String(initial.duration) : '',
  );
  const { busy, error, setError, run } = useSaveAction();

  async function save() {
    const kcal = parseNumInput(kcalStr);
    if (kcal == null || kcal <= 0) {
      setError('Enter the burned kcal — that is what this entry logs.');
      return;
    }
    const duration =
      durationStr.trim().length > 0
        ? (parseNumInput(durationStr) ?? 0)
        : (initial?.duration ?? 0);
    if (duration < 0) {
      setError('Duration cannot be negative.');
      return;
    }

    // Keep the original timestamp when the day did not change; otherwise
    // re-stamp at noon on the newly chosen day.
    let dateIso: string;
    if (initial && initial.date.slice(0, 10) === date) {
      dateIso = initial.date;
    } else {
      const [y, m, d] = date.split('-').map(Number);
      dateIso = toLocalIso(new Date(y, m - 1, d, 12, 0, 0, 0));
    }

    const physicalActivityDBO: PhysicalActivity = initial
      ? {
          ...initial.physicalActivityDBO,
          specificActivity: name.trim() || 'custom',
        }
      : {
          code: CUSTOM_ACTIVITY_CODE,
          specificActivity: name.trim() || 'custom',
          description: 'user-entered kcal',
          mets: 0,
          tags: [],
          type: 'conditioningExercise',
        };

    const payload: ActivityPayload = {
      id: initial?.id ?? newRecordId(),
      duration,
      burnedKcal: kcal,
      date: dateIso,
      physicalActivityDBO,
      userKcal: kcal,
      externalId: initial?.externalId ?? null,
      sourceReportedKcal: initial?.sourceReportedKcal ?? null,
      // Provenance of an imported workout rides through untouched; custom
      // rows carry null, so this is round-trip hygiene, not a live value.
      sourceAppName: initial?.sourceAppName ?? null,
    };

    await run(async () => {
      await push('activity', payload.id, payload);
      onClose();
    });
  }

  return (
    <Modal
      title={initial ? 'Edit activity' : 'Log activity'}
      onClose={onClose}
      // Enter runs the save — non-custom activities are read-only, so they
      // keep the keyboard to themselves.
      onSubmit={busy || !isCustom ? undefined : save}
      submitHint="↵ save · esc close"
    >
      {error ? <Banner kind="error">{error}</Banner> : null}
      {!isCustom ? (
        <Banner kind="warn">
          Only custom activities can be edited. Delete this one and log a
          custom entry instead.
        </Banner>
      ) : null}
      <p className="muted small">
        Custom activities log burned kcal directly — duration is optional.
      </p>
      <Field label="Name (optional)" hint='Shows as "Custom activity" when left empty.'>
        <ClearableInput
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Evening walk"
          disabled={!isCustom}
          autoFocus={initial == null}
        />
      </Field>
      <Field label="Date">
        <DatePicker
          value={date}
          onChange={setDate}
          align="left"
          disabled={!isCustom}
        />
      </Field>
      <div className="field-row">
        <Field label="Burned kcal">
          <input
            type="number"
            min="0"
            step="any"
            value={kcalStr}
            onChange={(e) => setKcalStr(e.target.value)}
            placeholder="required"
            disabled={!isCustom}
          />
        </Field>
        <Field label="Duration, minutes (optional)">
          <input
            type="number"
            min="0"
            step="any"
            value={durationStr}
            onChange={(e) => setDurationStr(e.target.value)}
            disabled={!isCustom}
          />
        </Field>
      </div>
      <div className="modal-actions">
        <button type="button" className="btn" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void save()}
          disabled={busy || !isCustom}
        >
          {busy ? 'Saving…' : initial ? 'Save changes' : 'Log activity'}
        </button>
      </div>
    </Modal>
  );
}