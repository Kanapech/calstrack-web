import { useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { useRecords } from '../state/useRecords';
import { ActivityEditor } from '../components/ActivityEditor';
import { Banner } from '../components/ui';
import { dayLabel, fmtKcal, fmtNum } from '../lib/format';
import { activityBurned } from '../lib/totals';
import {
  CUSTOM_ACTIVITY_CODE,
  activityLabel,
  payloadDay,
  type ActivityPayload,
} from '../lib/protocol';

export function ActivitiesPage() {
  const { remove } = useStore();
  const { activities } = useRecords();
  const [editor, setEditor] = useState<{
    existing: ActivityPayload | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Newest first, matching the app's activity list.
  const sorted = useMemo(
    () => [...activities].sort((a, b) => b.date.localeCompare(a.date)),
    [activities],
  );

  async function onDelete(activity: ActivityPayload) {
    if (
      !window.confirm(
        `Delete "${activityLabel(activity)}"? The phone removes it on its next sync.`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      await remove('activity', activity.id, activity);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      {error ? <Banner kind="error">{error}</Banner> : null}

      <div className="page-head">
        <h2>Activities</h2>
        <button
          className="btn btn-primary"
          onClick={() => setEditor({ existing: null })}
        >
          + Log activity
        </button>
      </div>

      <div className="card">
        {sorted.length === 0 ? (
          <div className="empty">
            No activities yet. Log one, or sync from the phone.
          </div>
        ) : (
          sorted.map((a) => {
            const isCustom =
              a.physicalActivityDBO.code === CUSTOM_ACTIVITY_CODE;
            return (
              <div className="row-item" key={a.id}>
                <div className="row-main">
                  <div className="row-title">{activityLabel(a)}</div>
                  <div className="row-sub">
                    {dayLabel(payloadDay(a.date))}
                    {a.duration > 0
                      ? ` · ${fmtNum(a.duration)} min`
                      : ''}
                    {!isCustom && a.physicalActivityDBO.mets > 0
                      ? ` · MET ${fmtNum(a.physicalActivityDBO.mets)}`
                      : ''}
                    {!isCustom ? (
                      <span className="badge muted" style={{ marginLeft: 8 }}>
                        from phone
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="row-value">
                  −{fmtKcal(activityBurned(a))} <span className="unit">kcal</span>
                </div>
                <div className="row-actions">
                  {isCustom ? (
                    <button
                      className="btn btn-sm btn-ghost"
                      onClick={() => setEditor({ existing: a })}
                    >
                      Edit
                    </button>
                  ) : null}
                  <button
                    className="btn btn-sm btn-ghost"
                    onClick={() => void onDelete(a)}
                  >
                    Delete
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
          onClose={() => setEditor(null)}
        />
      ) : null}
    </>
  );
}