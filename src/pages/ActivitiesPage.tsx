import { useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { useRecords } from '../state/useRecords';
import { ActivityEditor } from '../components/ActivityEditor';
import { ActivityIcon } from '../components/ActivityIcon';
import { DatePicker } from '../components/DatePicker';
import { DeleteButton } from '../components/DeleteButton';
import { WeekStrip, type WeekDayStat } from '../components/WeekStrip';
import { PencilIcon } from '../components/icons';
import { Banner, TotalItem } from '../components/ui';
import { dayLabel, fmtKcal, fmtNum, clockRange, shiftDayKey } from '../lib/format';
import { useSaveAction } from '../lib/useSaveAction';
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
  const { error, run } = useSaveAction();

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

  // What each day of the week strip burns, in one pass over all activities:
  // the kcal total and the entry count. Burned energy is always a number,
  // so the strip never shows the "—" a food without reported energy would.
  const weekStats = useMemo(() => {
    const map = new Map<string, WeekDayStat>();
    for (const a of activities) {
      const d = payloadDay(a.date);
      const cur = map.get(d) ?? { kcal: 0, energyReported: true, count: 0 };
      cur.kcal += activityBurned(a);
      cur.count += 1;
      map.set(d, cur);
    }
    return map;
  }, [activities]);

  function onDelete(activity: ActivityPayload) {
    void run(() => remove('activity', activity.id, activity));
  }

  return (
    <>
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

      {/* The week strip, the diary's navigation at activity scale: each cell
          carries what the day burned. */}
      <WeekStrip day={day} today={today} onDay={setDay} stats={weekStats} />

      <div className="totals">
        <TotalItem
          label="Burned"
          value={`−${fmtKcal(burned)}`}
          unit="kcal"
          primary
        />
        <TotalItem label="Active time" value={fmtNum(minutes)} unit="min" />
        <TotalItem
          label="Entries"
          value={dayActivities.length}
        />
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
            // The clock range an imported session spans, derived from its
            // stored start and exact duration — the phone's row shows it
            // beside the duration; manual entries carry no start worth
            // reading as a session.
            const range =
              a.externalId != null ? clockRange(a.date, a.duration) : null;
            const details = [
              a.duration > 0 ? `${fmtNum(a.duration)} min` : null,
              !isCustom && a.physicalActivityDBO.mets > 0
                ? `MET ${fmtNum(a.physicalActivityDBO.mets)}`
                : null,
              range,
            ].filter((s): s is string => s != null);
            return (
              <div className="row-item" key={a.id}>
                {/* The activity's icon tile — the phone app's per-activity
                    glyph, so the family (walk, bike, swim, lift…) reads at a
                    glance beside the name. */}
                <span className="activity-thumb">
                  <ActivityIcon activity={a} />
                </span>
                <div className="row-main">
                  <div className="row-title">
                    {activityLabel(a)}
                    {/* The app that wrote an imported workout, beside the
                        name in muted styling rather than in the sub-line:
                        it belongs to the activity, not to its clock range. */}
                    {a.sourceAppName ? (
                      <span className="row-source">{a.sourceAppName}</span>
                    ) : null}
                  </div>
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
                  {/* The round cross delete, two-step: cross → ? → ✓
                      before the entry leaves — no dialog. */}
                  <DeleteButton
                    label={`Delete ${activityLabel(a)}`}
                    onRemove={() => void onDelete(a)}
                  />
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
