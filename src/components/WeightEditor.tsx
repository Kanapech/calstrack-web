import { useState } from 'react';
import { useStore } from '../state/store';
import { Banner, ClearableInput, Field, Modal } from './ui';
import { DatePicker } from './DatePicker';
import { parseNumInput } from '../lib/format';
import { useSaveAction } from '../lib/useSaveAction';
import {
  localDayKey,
  payloadDay,
  toLocalIso,
  type WeightPayload,
} from '../lib/protocol';
import type { WeightRecord } from '../lib/records';

/**
 * Add-or-edit modal for one weight-log entry. There is exactly one record
 * per day (`weight:<yyyy-MM-dd>`), and the app rejects a payload whose
 * date falls on a different day than its key — so saving on a new date
 * writes the new key first, then tombstones the old one.
 */
export function WeightEditor({
  initial,
  onClose,
}: {
  initial: WeightRecord | null;
  onClose: () => void;
}) {
  const { push, remove } = useStore();

  const [date, setDate] = useState(
    initial ? payloadDay(initial.payload.date) : localDayKey(new Date()),
  );
  const [kgStr, setKgStr] = useState(
    initial ? String(initial.payload.weightKg) : '',
  );
  const [note, setNote] = useState(initial?.payload.note ?? '');
  const { busy, error, setError, run } = useSaveAction();

  async function save() {
    const kg = parseNumInput(kgStr);
    if (kg == null || kg <= 0) {
      setError('Enter a weight above zero.');
      return;
    }
    const [y, m, d] = date.split('-').map(Number);
    if (!y || !m || !d) {
      setError('Pick a valid date.');
      return;
    }
    const payload: WeightPayload = {
      // Noon on the chosen day: same calendar day as the key, which is
      // all the app's protocol check requires.
      date: toLocalIso(new Date(y, m - 1, d, 12, 0, 0, 0)),
      weightKg: kg,
      note: note.trim() || null,
    };
    await run(async () => {
      await push('weight', date, payload);
      const oldDay = initial ? payloadDay(initial.payload.date) : null;
      if (initial && oldDay && oldDay !== date) {
        // The date moved: retire the old key with a tombstone so the
        // phone drops it on its next pull.
        await remove('weight', initial.recordId, initial.payload);
      }
      onClose();
    });
  }

  return (
    <Modal
      title={initial ? 'Edit weight entry' : 'Log weight'}
      onClose={onClose}
      // Enter runs the save — type the weight, press Enter.
      onSubmit={busy ? undefined : save}
      submitHint="↵ save · esc close"
    >
      {error ? <Banner kind="error">{error}</Banner> : null}
      <Field label="Date" hint="One entry per day — moving the date replaces the old one.">
        <DatePicker value={date} onChange={setDate} align="left" />
      </Field>
      <Field label="Weight, kg">
        <input
          type="number"
          min="0"
          step="any"
          value={kgStr}
          onChange={(e) => setKgStr(e.target.value)}
          placeholder="e.g. 72.4"
          autoFocus={initial == null}
        />
      </Field>
      <Field label="Note (optional)">
        <ClearableInput
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="e.g. after holiday"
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
          {busy ? 'Saving…' : initial ? 'Save changes' : 'Log weight'}
        </button>
      </div>
    </Modal>
  );
}