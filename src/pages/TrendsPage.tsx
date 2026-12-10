import { useMemo, useState } from 'react';
import { useRecords } from '../state/useRecords';
import { WeightEditor } from '../components/WeightEditor';
import { Segmented } from '../components/ui';
import { FlameIcon } from '../components/icons';
import { dayLabel, fmtKcal, fmtNum, shiftDayKey } from '../lib/format';
import { localDayKey, payloadDay } from '../lib/protocol';
import {
  ZERO_TOTALS,
  intakeTotals,
  sumTotals,
  type NutrientTotals,
} from '../lib/totals';
import { daysBetween, streakStats, weightProjection } from '../lib/trendsCalc';

// The Trends view, mirroring the phone app's TrendsPage with the parts the
// sync wire cannot carry dropped or re-purposed: there are no goals, no
// water log and no tracked days on the wire — only intakes, activities and
// weights — so the streak counts days with food logged, the macro card has
// no goal bars to fill, and the weight card projects a rate without a
// target-weight horizon.

type RangeKey = '7' | '30' | '90' | 'all';

const RANGES: readonly { value: RangeKey; label: string }[] = [
  { value: '7', label: '7d' },
  { value: '30', label: '30d' },
  { value: '90', label: '90d' },
  // 'all' is the sentinel the phone's bloc resolves to the full span of the
  // user's data (see the windowDays computation below).
  { value: 'all', label: 'All' },
];

// Atwater densities the phone's MacroCalc uses, for the daily-average
// card's energy-share bars.
const KCAL_PER_G = { carbs: 4, fat: 9, protein: 4 } as const;

interface MacroRow {
  key: keyof typeof KCAL_PER_G;
  label: string;
  avg: number;
  share: number;
}

/**
 * Smooth cubic-bezier path through `pts`, the way fl_chart's curved lines
 * read: every segment's control points come from the Catmull-Rom tangents
 * of its neighbours, so the line sweeps roundish through each point instead
 * of kinking at it. The first and last segments clamp their tangent
 * neighbour to the endpoint, so the curve starts and ends exactly on the
 * first and last reading.
 */
function smoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return '';
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(i - 1, 0)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(i + 2, pts.length - 1)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

/**
 * Per-day intake kcal across the window. Missing days plot 0, like the
 * phone's chart; the dashed reference line is the average on logged days —
 * the phone's average-goal line re-purposed, since the wire has no goals.
 *
 * Hovering a point lights a crosshair through it and raises a tooltip with
 * the day and its kcal — the reading the eye wants without squinting at
 * the axis. The invisible fat hit-circles make small dots easy to catch.
 */
function CaloriesChart({
  days,
  kcal,
  avg,
}: {
  days: string[];
  kcal: number[];
  avg: number | null;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = 150;
  const PAD = 12;
  const maxV = kcal.reduce((m, v) => (v > m ? v : m), 0);
  const maxY = Math.max(maxV, avg ?? 0) * 1.15 + 1;
  const x = (i: number) =>
    PAD + (i * (W - 2 * PAD)) / Math.max(days.length - 1, 1);
  const y = (v: number) => H - PAD - (v / maxY) * (H - 2 * PAD);
  const pts = kcal.map((v, i) => ({ x: x(i), y: y(v) }));
  const line = smoothPath(pts);
  // The soft area under the line — the app's BarAreaData wash at 0.12 alpha.
  const area = `${line} L${pts[pts.length - 1].x.toFixed(1)},${H - PAD} L${pts[0].x.toFixed(1)},${H - PAD} Z`;
  const dotR = days.length <= 7 ? 3 : days.length <= 90 ? 2 : 1.2;
  const hitR = Math.max(dotR + 7, 11);
  const maxLabel = `${fmtKcal(maxV)} kcal`;
  const labelW = maxLabel.length * 5.8 + 18;
  // The tooltip hugs the point but never leaves the card: clamped away from
  // the edges, and flipped under the point when the point itself is high.
  const tipX = hover == null ? 0 : Math.min(Math.max((pts[hover].x / W) * 100, 8), 92);
  const tipBelow = hover != null && pts[hover].y < H * 0.3;

  return (
    <div className="chart-wrap">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Calories per day"
        style={{ width: '100%', height: 'auto', display: 'block' }}
      >
        <path d={area} fill="var(--accent)" fillOpacity={0.12} />
        <path
          d={line}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {avg != null && avg > 0 ? (
          <>
            <line
              x1={PAD}
              x2={W - PAD}
              y1={y(avg)}
              y2={y(avg)}
              stroke="var(--muted)"
              strokeWidth="1.2"
              strokeDasharray="6 4"
            />
            <text
              x={W - PAD}
              y={y(avg) - 4}
              textAnchor="end"
              fontSize="10"
              fill="var(--muted)"
            >
              avg
            </text>
          </>
        ) : null}
        {/* The crosshair: a faint dashed drop from the hovered point to the
            baseline, so the reading lines up under the tooltip. */}
        {hover != null ? (
          <line
            x1={pts[hover].x}
            x2={pts[hover].x}
            y1={PAD}
            y2={H - PAD}
            stroke="var(--border-strong)"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
        ) : null}
        {kcal.map((v, i) => (
          <g key={days[i]}>
            <circle
              cx={x(i)}
              cy={y(v)}
              r={hover === i ? dotR + 1.5 : dotR}
              fill="var(--accent)"
              stroke={hover === i ? 'var(--surface)' : 'none'}
              strokeWidth={hover === i ? 1.5 : 0}
            />
            {/* The fat invisible hit target: the dots themselves are 1–3 px
                in a 640-wide viewBox, far too small to catch a cursor. */}
            <circle
              cx={x(i)}
              cy={y(v)}
              r={hitR}
              fill="transparent"
              style={{ cursor: 'pointer' }}
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover(null)}
            />
          </g>
        ))}
        {/* The max label sits on a little pill, the way the card header's
            stats do — width estimated from the label's character count. */}
        <rect
          x={PAD}
          y={2}
          width={labelW}
          height={16}
          rx={8}
          fill="var(--surface-2)"
        />
        <text
          x={PAD + labelW / 2}
          y={14}
          textAnchor="middle"
          fontSize="10"
          fill="var(--muted)"
        >
          {maxLabel}
        </text>
        <text x={PAD} y={H - 2} fontSize="11" fill="var(--muted)">
          0
        </text>
      </svg>
      {hover != null ? (
        <div
          className={`chart-tip${tipBelow ? ' is-below' : ''}`}
          style={{ left: `${tipX}%`, top: `${(pts[hover].y / H) * 100}%` }}
        >
          <span>{dayLabel(days[hover])}</span>
          <span>
            <b>{fmtKcal(kcal[hover])}</b> kcal
          </span>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Weight entries inside the window, one calendar day per x unit and a dot
 * on each reading — the phone's WeightTrendChart, hand-rolled like the
 * weight page's chart. Hovering a reading lights its crosshair and raises
 * the tooltip with the day and the kilogram value.
 */
function WeightTrendChart({
  points,
  windowStart,
  windowDays,
}: {
  points: { day: string; kg: number }[];
  windowStart: string;
  windowDays: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) {
    return (
      <div className="empty small">
        Log at least two entries in this range to see the trend.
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
  const x = (day: string) =>
    PAD +
    (Math.min(daysBetween(windowStart, day), windowDays - 1) *
      (W - 2 * PAD)) /
      Math.max(windowDays - 1, 1);
  const y = (kg: number) => H - PAD - ((kg - min) / span) * (H - 2 * PAD);
  const pts = points.map((p) => ({ x: x(p.day), y: y(p.kg) }));
  const line = smoothPath(pts);
  // The soft area under the line — the app's BarAreaData wash at 0.12 alpha.
  const area = `${line} L${pts[pts.length - 1].x.toFixed(1)},${H - PAD} L${pts[0].x.toFixed(1)},${H - PAD} Z`;
  const dotR = points.length <= 60 ? 3 : 1.5;
  const hitR = Math.max(dotR + 7, 11);
  // As the calorie chart's: clamped inside the card, flipped below when the
  // reading sits near the top.
  const tipX =
    hover == null ? 0 : Math.min(Math.max((pts[hover].x / W) * 100, 8), 92);
  const tipBelow = hover != null && pts[hover].y < H * 0.3;

  return (
    <div className="chart-wrap">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Weight trend"
        style={{ width: '100%', height: 'auto', display: 'block' }}
      >
        <path d={area} fill="var(--accent)" fillOpacity={0.12} />
        <path
          d={line}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {hover != null ? (
          <line
            x1={pts[hover].x}
            x2={pts[hover].x}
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
              cx={x(p.day)}
              cy={y(p.kg)}
              r={hover === i ? dotR + 1.5 : dotR}
              fill="var(--accent)"
              stroke={hover === i ? 'var(--surface)' : 'none'}
              strokeWidth={hover === i ? 1.5 : 0}
            />
            <circle
              cx={x(p.day)}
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
          style={{ left: `${tipX}%`, top: `${(pts[hover].y / H) * 100}%` }}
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

export function TrendsPage() {
  const { intakes, activities, weights } = useRecords();
  const [range, setRange] = useState<RangeKey>('7');
  const [loggingWeight, setLoggingWeight] = useState(false);

  const data = useMemo(() => {
    const today = localDayKey(new Date());

    // Per-day intake totals, and the set of days with any food logged —
    // the web's stand-in for the phone's goal-based on-track days.
    const totalsByDay = new Map<string, NutrientTotals>();
    for (const intake of intakes) {
      const day = payloadDay(intake.dateTime);
      const prev = totalsByDay.get(day) ?? ZERO_TOTALS;
      totalsByDay.set(day, sumTotals([prev, intakeTotals(intake)]));
    }
    const loggedDays = new Set(totalsByDay.keys());

    // "All" stretches back to exactly the earliest record — intakes,
    // activities and weights alike — so the charts begin at the first entry
    // instead of padding empty days in front of it. A 2-day floor keeps a
    // single entry renderable; with no data at all, 30 is a sensible
    // empty-chart width (the phone's bloc does the same).
    let earliest: string | null = null;
    const consider = (day: string) => {
      if (earliest === null || day < earliest) earliest = day;
    };
    for (const i of intakes) consider(payloadDay(i.dateTime));
    for (const a of activities) consider(payloadDay(a.date));
    for (const w of weights) consider(payloadDay(w.payload.date));

    const windowDays =
      range === 'all'
        ? earliest === null
          ? 30
          : Math.min(Math.max(daysBetween(earliest, today) + 1, 2), 3650)
        : Number(range);
    const windowStart = shiftDayKey(today, -(windowDays - 1));

    // The full per-day series across the window; missing days contribute 0.
    const days: string[] = [];
    const kcal: number[] = [];
    let sumKcalLogged = 0;
    let loggedCount = 0;
    let sumCarbs = 0;
    let sumFat = 0;
    let sumProtein = 0;
    for (let i = 0; i < windowDays; i++) {
      const day = shiftDayKey(windowStart, i);
      days.push(day);
      const t = totalsByDay.get(day);
      kcal.push(t?.kcal ?? 0);
      if (t) {
        loggedCount++;
        sumKcalLogged += t.kcal;
        sumCarbs += t.carbs;
        sumFat += t.fat;
        sumProtein += t.protein;
      }
    }
    const avgKcal = loggedCount === 0 ? null : sumKcalLogged / loggedCount;

    // Macro daily averages — the window's sum over the window length, like
    // the phone's card, so sparse logging reads as sparse. The bars show
    // each macro's share of the macro-derived energy (4/9/4 kcal per gram)
    // because there is no goal to fill a progress bar against.
    const macroSums = [
      { key: 'carbs' as const, label: 'Carbs', grams: sumCarbs },
      { key: 'fat' as const, label: 'Fat', grams: sumFat },
      { key: 'protein' as const, label: 'Protein', grams: sumProtein },
    ];
    const macroKcalTotal = macroSums.reduce(
      (sum, m) => sum + (m.grams / windowDays) * KCAL_PER_G[m.key],
      0,
    );
    const macroRows: MacroRow[] = macroSums.map((m) => {
      const kcalPerDay = (m.grams / windowDays) * KCAL_PER_G[m.key];
      return {
        key: m.key,
        label: m.label,
        avg: m.grams / windowDays,
        share: macroKcalTotal > 0 ? (kcalPerDay / macroKcalTotal) * 100 : 0,
      };
    });

    // Streak within the window, plus the week-over-week logged-days delta.
    // The prior week is counted from all intakes regardless of the window,
    // like the phone's separate priorWeek fetch.
    const streak = streakStats(loggedDays, windowStart, today);
    const weekStart = shiftDayKey(today, -6);
    const priorWeekStart = shiftDayKey(today, -13);
    const priorWeekEnd = shiftDayKey(today, -7);
    let thisWeek = 0;
    let priorWeek = 0;
    for (const day of loggedDays) {
      if (day >= weekStart && day <= today) thisWeek++;
      else if (day >= priorWeekStart && day <= priorWeekEnd) priorWeek++;
    }
    // Suppress the chip when the prior week is empty — a new user with no
    // baseline would otherwise see a large green delta against 0.
    const weekDelta = priorWeek === 0 ? null : thisWeek - priorWeek;

    // Weight entries inside the window, oldest first.
    const weightPoints = weights
      .map((w) => ({
        day: payloadDay(w.payload.date),
        kg: w.payload.weightKg,
      }))
      .filter((p) => p.day >= windowStart && p.day <= today)
      .sort((a, b) => a.day.localeCompare(b.day));
    const projection = weightProjection(weightPoints);

    return {
      windowStart,
      windowDays,
      days,
      kcal,
      avgKcal,
      loggedCount,
      macroRows,
      streak,
      weekDelta,
      weightPoints,
      projection,
    };
  }, [intakes, activities, weights, range]);

  const rate = data.projection;

  return (
    <>
      <div className="page-head">
        <h2>Trends</h2>
        <Segmented
          value={range}
          options={RANGES}
          onChange={setRange}
          ariaLabel="Trends range"
        />
      </div>

      <div className="card streak-card">
        <span className="streak-flame" aria-hidden="true">
          <FlameIcon width={26} height={26} />
        </span>
        <div className="streak-main">
          <div className="streak-num">{data.streak.current}</div>
          <div className="streak-label">day streak</div>
          <div className="muted small">days with food logged</div>
        </div>
        <div className="streak-side">
          {data.weekDelta != null && data.weekDelta !== 0 ? (
            <span
              className={`week-delta ${data.weekDelta > 0 ? 'up' : 'down'}`}
              title="Logged days vs. the prior week"
            >
              {data.weekDelta > 0 ? '▲' : '▼'} {Math.abs(data.weekDelta)}
            </span>
          ) : null}
          <span className="muted small">best {data.streak.longest}</span>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Calories</h3>
          {data.avgKcal != null ? (
            <span className="badge">
              avg {fmtKcal(data.avgKcal)} kcal on logged days
            </span>
          ) : null}
        </div>
        {data.loggedCount === 0 ? (
          <div className="empty small">No food logged in this range.</div>
        ) : (
          <CaloriesChart
            days={data.days}
            kcal={data.kcal}
            avg={data.avgKcal}
          />
        )}
      </div>

      <div className="card">
        <h3>Daily average</h3>
        {data.loggedCount === 0 ? (
          <div className="empty small">No food logged in this range.</div>
        ) : (
          data.macroRows.map((row) => (
            <div className="macro-row" key={row.key}>
              <div className="macro-row-head">
                <span className="macro-row-label">
                  <span className={`macro-dot ${row.key}`} />
                  {row.label}
                </span>
                <span className="macro-row-val">
                  {fmtNum(row.avg, 0)} g/day
                </span>
              </div>
              <div
                className="macro-bar"
                title={`${fmtNum(row.share)}% of macro energy`}
              >
                <div
                  className="macro-fill"
                  style={{
                    width: `${row.share}%`,
                    background: `var(--macro-${row.key})`,
                  }}
                />
              </div>
            </div>
          ))
        )}
      </div>

      <div className="card">
        <div className="card-head">
          <h3>Weight</h3>
          <button
            className="btn btn-sm"
            onClick={() => setLoggingWeight(true)}
          >
            + Log weight
          </button>
        </div>
        {rate != null ? (
          <div className="muted small" style={{ marginBottom: 10 }}>
            {rate > 0 ? '+' : rate < 0 ? '−' : ''}
            {fmtNum(Math.abs(rate))} kg/week
          </div>
        ) : null}
        <WeightTrendChart
          points={data.weightPoints}
          windowStart={data.windowStart}
          windowDays={data.windowDays}
        />
      </div>

      {loggingWeight ? (
        <WeightEditor initial={null} onClose={() => setLoggingWeight(false)} />
      ) : null}
    </>
  );
}