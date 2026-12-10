import { useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { useRecords } from '../state/useRecords';
import { WeightEditor } from '../components/WeightEditor';
import { DeleteButton } from '../components/DeleteButton';
import { PencilIcon } from '../components/icons';
import { Banner } from '../components/ui';
import { dayLabel, fmtNum } from '../lib/format';
import { payloadDay } from '../lib/protocol';
import type { WeightRecord } from '../lib/records';

const byDay = (a: WeightRecord, b: WeightRecord) =>
  payloadDay(a.payload.date).localeCompare(payloadDay(b.payload.date));

/**
 * Chronological SVG line chart of the weight log. Hovering a reading lights
 * its crosshair and raises the tooltip with the day and the kilogram value —
 * the same readout the trends charts give, so every chart in the app
 * answers the cursor the same way.
 */
function WeightChart({ entries }: { entries: WeightRecord[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const points = useMemo(
    () =>
      [...entries]
        .sort(byDay)
        .map((w) => ({
          day: payloadDay(w.payload.date),
          kg: w.payload.weightKg,
        })),
    [entries],
  );

  if (points.length < 2) {
    return (
      <div className="empty small">
        Log at least two entries to see the trend.
      </div>
    );
  }

  const W = 640;
  const H = 160;
  const PAD = 12;
  const ks = points.map((p) => p.kg);
  const min = Math.min(...ks);
  const max = Math.max(...ks);
  const span = max - min || 1;
  const x = (i: number) => PAD + (i * (W - 2 * PAD)) / (points.length - 1);
  const y = (kg: number) => H - PAD - ((kg - min) / span) * (H - 2 * PAD);
  const line = points
    .map(
      (p, i) =>
        `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.kg).toFixed(1)}`,
    )
    .join(' ');
  const area = `${line} L${x(points.length - 1).toFixed(1)},${H - PAD} L${x(0).toFixed(1)},${H - PAD} Z`;
  const dotR = points.length <= 60 ? 3 : 1.5;
  const hitR = Math.max(dotR + 7, 11);
  // Clamped inside the card, flipped below when the reading sits near the
  // top — the trends charts' placement rules, verbatim.
  const tipX =
    hover == null ? 0 : Math.min(Math.max((x(hover) / W) * 100, 8), 92);
  const tipBelow = hover != null && y(points[hover].kg) < H * 0.3;

  return (
    <div className="chart-wrap">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Weight trend"
        style={{ width: '100%', height: 'auto', display: 'block' }}
      >
        <path d={area} fill="var(--accent-soft)" />
        <path
          d={line}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {hover != null ? (
          <line
            x1={x(hover)}
            x2={x(hover)}
            y1={PAD}
            y2={H - PAD}
            stroke="var(--border-strong)"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
        ) : null}
        {points.map((p, i) => (
          <g key={p.day}>
            <circle
              cx={x(i)}
              cy={y(p.kg)}
              r={hover === i ? dotR + 1.5 : dotR}
              fill="var(--accent)"
              stroke={hover === i ? 'var(--surface)' : 'none'}
              strokeWidth={hover === i ? 1.5 : 0}
            />
            {/* The fat invisible hit target, as on the trends charts. */}
            <circle
              cx={x(i)}
              cy={y(p.kg)}
              r={hitR}
              fill="transparent"
              style={{ cursor: 'pointer' }}
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover(null)}
            />
          </g>
        ))}
        <text x={PAD} y={PAD - 2} fontSize="11" fill="var(--muted)">
          {fmtNum(max)} kg
        </text>
        <text x={PAD} y={H - 2} fontSize="11" fill="var(--muted)">
          {fmtNum(min)} kg
        </text>
      </svg>
      {hover != null ? (
        <div
          className={`chart-tip${tipBelow ? ' is-below' : ''}`}
          style={{ left: `${tipX}%`, top: `${(y(points[hover].kg) / H) * 100}%` }}
        >
          <span>{dayLabel(points[hover].day)}</span>
          <span>
            <b>{fmtNum(points[hover].kg)}</b> kg
          </span>
        </div>
      ) : null}
    </div>
  );
}

export function WeightPage() {
  const { remove } = useStore();
  const { weights } = useRecords();
  const [editor, setEditor] = useState<{
    existing: WeightRecord | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const newestFirst = useMemo(
    () => [...weights].sort((a, b) => byDay(b, a)),
    [weights],
  );

  const latest = newestFirst[0];
  const delta = useMemo(() => {
    if (weights.length < 2) return null;
    const chrono = [...weights].sort(byDay);
    return (
      chrono[chrono.length - 1].payload.weightKg -
      chrono[0].payload.weightKg
    );
  }, [weights]);

  async function onDelete(w: WeightRecord) {
    setError(null);
    try {
      await remove('weight', w.recordId, w.payload);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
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
          <div className="total-item is-primary">
            <div className="label">Latest</div>
            <div className="value">
              {fmtNum(latest.payload.weightKg)} <small>kg</small>
            </div>
          </div>
          <div className="total-item">
            <div className="label">Since first entry</div>
            <div className="value">
              {delta == null
                ? '—'
                : `${delta > 0 ? '+' : delta < 0 ? '−' : ''}${fmtNum(Math.abs(delta))} `}
              <small>kg</small>
            </div>
          </div>
          <div className="total-item">
            <div className="label">Entries</div>
            <div className="value">{weights.length}</div>
          </div>
        </div>
      ) : null}

      <div className="card">
        <h3>Trend</h3>
        <WeightChart entries={weights} />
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