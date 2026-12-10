import { useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { useRecords } from '../state/useRecords';
import { WeightEditor } from '../components/WeightEditor';
import { DeleteButton } from '../components/DeleteButton';
import { WeightTrendChart } from '../components/charts';
import { PencilIcon } from '../components/icons';
import { Banner, TotalItem } from '../components/ui';
import { dayLabel, fmtNum } from '../lib/format';
import { payloadDay } from '../lib/protocol';
import { daysBetween } from '../lib/trendsCalc';
import { useSaveAction } from '../lib/useSaveAction';
import type { WeightRecord } from '../lib/records';

const byDay = (a: WeightRecord, b: WeightRecord) =>
  payloadDay(a.payload.date).localeCompare(payloadDay(b.payload.date));

export function WeightPage() {
  const { remove } = useStore();
  const { weights } = useRecords();
  const [editor, setEditor] = useState<{
    existing: WeightRecord | null;
  } | null>(null);
  const { error, run } = useSaveAction();

  // Chronological one-per-day readings, the shape the trend chart draws.
  const points = useMemo(
    () =>
      [...weights]
        .sort(byDay)
        .map((w) => ({
          day: payloadDay(w.payload.date),
          kg: w.payload.weightKg,
        })),
    [weights],
  );

  const newestFirst = useMemo(
    () => [...weights].sort((a, b) => byDay(b, a)),
    [weights],
  );

  const latest = newestFirst[0];
  const delta =
    points.length < 2 ? null : points[points.length - 1].kg - points[0].kg;

  function onDelete(w: WeightRecord) {
    void run(() => remove('weight', w.recordId, w.payload));
  }

  return (
    <>
      {error ? <Banner kind="error">{error}</Banner> : null}

      <div className="page-head">
        <h2>Weight</h2>
        <button
          className="btn btn-primary"
          onClick={() => setEditor({ existing: null })}
        >
          + Log weight
        </button>
      </div>

      {latest ? (
        <div className="totals" style={{ marginBottom: 16 }}>
          <TotalItem
            label="Latest"
            value={fmtNum(latest.payload.weightKg)}
            unit="kg"
            primary
          />
          <TotalItem
            label="Since first entry"
            value={
              delta == null
                ? '—'
                : `${delta > 0 ? '+' : delta < 0 ? '−' : ''}${fmtNum(Math.abs(delta))}`
            }
            unit="kg"
          />
          <TotalItem label="Entries" value={weights.length} />
        </div>
      ) : null}

      <div className="card">
        <h3>Trend</h3>
        {points.length < 2 ? (
          <div className="empty small">
            Log at least two entries to see the trend.
          </div>
        ) : (
          <WeightTrendChart
            points={points}
            windowStart={points[0].day}
            windowDays={
              daysBetween(points[0].day, points[points.length - 1].day) + 1
            }
          />
        )}
      </div>

      <div className="card">
        <h3>History</h3>
        {newestFirst.length === 0 ? (
          <div className="empty">
            No weight entries yet. Log one, or sync from the phone.
          </div>
        ) : (
          newestFirst.map((w) => (
            <div className="row-item" key={w.recordId}>
              <div className="row-main">
                <div className="row-title">
                  {dayLabel(payloadDay(w.payload.date))}
                </div>
                {w.payload.note ? (
                  <div className="row-sub">{w.payload.note}</div>
                ) : null}
              </div>
              <div className="row-value">
                {fmtNum(w.payload.weightKg)} <span className="unit">kg</span>
              </div>
              <div className="row-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-icon"
                  onClick={() => setEditor({ existing: w })}
                  title="Edit"
                  aria-label={`Edit the ${dayLabel(payloadDay(w.payload.date))} entry`}
                >
                  <PencilIcon width={15} height={15} />
                </button>
                {/* The round cross delete, two-step: cross → ? → ✓ before
                    the entry leaves — no dialog. */}
                <DeleteButton
                  label={`Delete the ${dayLabel(payloadDay(w.payload.date))} entry`}
                  onRemove={() => void onDelete(w)}
                />
              </div>
            </div>
          ))
        )}
      </div>

      {editor ? (
        <WeightEditor
          initial={editor.existing}
          onClose={() => setEditor(null)}
        />
      ) : null}
    </>
  );
}