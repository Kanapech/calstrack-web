import { useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { useRecords } from '../state/useRecords';
import { ActivityEditor } from '../components/ActivityEditor';
import { DatePicker } from '../components/DatePicker';
import { useConfirm } from '../components/ConfirmDialog';
import { CloseIcon, PencilIcon } from '../components/icons';
import { Banner } from '../components/ui';
import { dayLabel, fmtKcal, fmtNum, shiftDayKey } from '../lib/format';
import { activityBurned } from '../lib/totals';
import {
  CUSTOM_ACTIVITY_CODE,
  activityLabel,
  localDayKey,
  payloadDay,
  type ActivityPayload,
} from '../lib/protocol';

/**
 * Activities grouped by day, mirroring the diary: pick a day (or step
 * through days), see what was burned on it, and log new entries against
 * the day in view.
 */
export function ActivitiesPage() {
  const { remove } = useStore();
  const { activities } = useRecords();
  const [day, setDay] = useState(() => localDayKey(new Date()));
  const [editor, setEditor] = useState<{
    existing: ActivityPayload | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();

  const today = localDayKey(new Date());

  // Chronological within the selected day.
  const dayActivities = useMemo(
    () =>
      activities
        .filter((a) => payloadDay(a.date) === day)
        .sort((a, b) => a.date.localeCompare(b.date)),
    [activities, day],
  );

  const burned = useMemo(
    () => dayActivities.reduce((sum, a) => sum + activityBurned(a), 0),
    [dayActivities],
  );

  const minutes = useMemo(
    () => dayActivities.reduce((sum, a) => sum + a.duration, 0),
    [dayActivities],
  );

  async function onDelete(activity: ActivityPayload) {
    const ok = await confirm(
      `Delete "${activityLabel(activity)}"?`,
      'The phone removes it on its next sync.',
    );
    if (!ok) return;
    setError(null);
    try {
      await remove('activity', activity.id, activity);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      {confirmDialog}
      {error ? <Banner kind="error">{error}</Banner> : null}

      <div className="page-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            className="btn btn-sm"
            onClick={() => setDay(shiftDayKey(day, -1))}
            title="Previous day"
          >
            ‹
          </button>
          <h2 style={{ minWidth: 190, textAlign: 'center' }}>
            {dayLabel(day)}
          </h2>
          <button
            className="btn btn-sm"
            onClick={() => setDay(shiftDayKey(day, 1))}
            title="Next day"
          >
            ›
          </button>
          {day !== today ? (
            <button className="btn btn-sm btn-ghost" onClick={() => setDay(today)}>
              Today
            </button>
          ) : null}
        </div>
        <DatePicker value={day} onChange={setDay} />
      </div>

      <div className="totals">
        <div className="total-item is-primary">
          <div className="label">Burned</div>
          <div className="value">
            −{fmtKcal(burned)} <small>kcal</small>
          </div>
        </div>
        <div className="total-item">
          <div className="label">Active time</div>
          <div className="value">
            {fmtNum(minutes)} <small>min</small>
          </div>
        </div>
        <div className="total-item">
          <div className="label">Entries</div>
          <div className="value">{dayActivities.length}</div>
        </div>
      </div>

      <div className="section-title">
        <span>Activities</span>
        <button
          className="btn btn-sm"
          onClick={() => setEditor({ existing: null })}
        >
          + Add
        </button>
      </div>
      <div className="card">
        {dayActivities.length === 0 ? (
          <div className="empty small">Nothing logged for this day.</div>
        ) : (
          dayActivities.map((a) => {
            const isCustom =
              a.physicalActivityDBO.code === CUSTOM_ACTIVITY_CODE;
            const details = [
              a.duration > 0 ? `${fmtNum(a.duration)} min` : null,
              !isCustom && a.physicalActivityDBO.mets > 0
                ? `MET ${fmtNum(a.physicalActivityDBO.mets)}`
                : null,
            ].filter((s): s is string => s != null);
            return (
              <div className="row-item" key={a.id}>
                <div className="row-main">
                  <div className="row-title">{activityLabel(a)}</div>
                  {details.length > 0 || !isCustom ? (
                    <div className="row-sub">
                      {details.length > 0 ? details.join(' · ') : null}
                      {!isCustom ? (
                        <span
                          className="badge muted"
                          style={
                            details.length > 0 ? { marginLeft: 8 } : undefined
                          }
                        >
                          from phone
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <div className="row-value">
                  −{fmtKcal(activityBurned(a))} <span className="unit">kcal</span>
                </div>
                <div className="row-actions">
                  {isCustom ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-icon"
                      onClick={() => setEditor({ existing: a })}
                      title="Edit"
                      aria-label={`Edit ${activityLabel(a)}`}
                    >
                      <PencilIcon width={15} height={15} />
                    </button>
                  ) : null}
                  {/* The round cross delete — the diary rows' pattern. */}
                  <button
                    type="button"
                    className="picked-remove"
                    onClick={() => void onDelete(a)}
                    title="Delete"
                    aria-label={`Delete ${activityLabel(a)}`}
                  >
                    <CloseIcon width={14} height={14} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {editor ? (
        <ActivityEditor
          initial={editor.existing}
          initialDay={day}
          onClose={() => setEditor(null)}
        />
      ) : null}
    </>
  );
}
