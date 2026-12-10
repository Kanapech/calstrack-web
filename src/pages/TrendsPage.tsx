import { useMemo, useState } from 'react';
import { useRecords } from '../state/useRecords';
import { WeightEditor } from '../components/WeightEditor';
import { WeightTrendChart } from '../components/charts';
import { Segmented } from '../components/ui';
import { FlameIcon } from '../components/icons';
import { LineChart } from '../components/LineChart';
import {
  dayLabel,
  fmtKcal,
  fmtNum,
  shiftDayKey,
} from '../lib/format';
import { localDayKey, payloadDay } from '../lib/protocol';
import {
  KCAL_PER_G,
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

interface MacroRow {
  key: keyof typeof KCAL_PER_G;
  label: string;
  avg: number;
  share: number;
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
  const W = 640;
  const H = 150;
  const PAD = 12;
  const maxV = kcal.reduce((m, v) => (v > m ? v : m), 0);
  const maxY = Math.max(maxV, avg ?? 0) * 1.15 + 1;
  const x = (i: number) =>
    PAD + (i * (W - 2 * PAD)) / Math.max(days.length - 1, 1);
  const y = (v: number) => H - PAD - (v / maxY) * (H - 2 * PAD);
  const dotR = days.length <= 7 ? 3 : days.length <= 90 ? 2 : 1.2;
  const maxLabel = `${fmtKcal(maxV)} kcal`;
  const labelW = maxLabel.length * 5.8 + 18;

  return (
    <LineChart
      points={kcal.map((v, i) => ({ x: x(i), y: y(v) }))}
      width={W}
      height={H}
      pad={PAD}
      dotR={dotR}
      ariaLabel="Calories per day"
      tooltip={(i) => (
        <>
          <span>{dayLabel(days[i])}</span>
          <span>
            <b>{fmtKcal(kcal[i])}</b> kcal
          </span>
        </>
      )}
    >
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
    </LineChart>
  );
}

/** The heatmap's window: 26 weeks — a little over half a year, the span
 *  where a streak reads as a pattern. */
const HEATMAP_WEEKS = 26;

/**
 * The streak heatmap: twenty-six weeks of logged days in the calendar
 * shape. Each cell is one day, tinted by how its energy landed against the
 * synced goal — nothing logged stays bare, and with no goal every logged
 * day simply lights up. Today wears a ring; future days stay empty.
 */
function StreakHeatmap({
  totalsByDay,
  goal,
}: {
  totalsByDay: Map<string, NutrientTotals>;
  goal: number | null;
}) {
  const today = localDayKey(new Date());
  // Weeks run Sunday-first and end with the week holding today, so the
  // grid's last column is always the current one.
  const [ty, tm, td] = today.split('-').map(Number);
  const endKey = shiftDayKey(today, 6 - new Date(ty, tm - 1, td).getDay());
  const weeks: string[][] = [];
  for (let w = HEATMAP_WEEKS - 1; w >= 0; w--) {
    const sunday = shiftDayKey(endKey, -w * 7);
    weeks.push(Array.from({ length: 7 }, (_, d) => shiftDayKey(sunday, d)));
  }

  // Month labels: a column wears one when its first day opens a new month,
  // the way calendar apps head their week columns.
  const monthOf = (dayKey: string) => {
    const [y, m] = dayKey.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString(undefined, {
      month: 'short',
    });
  };
  let lastMonth = '';
  const monthLabels = weeks.map((week) => {
    const m = monthOf(week[0]);
    const label = m !== lastMonth ? m : '';
    lastMonth = m;
    return label;
  });

  // How a day tints: bare when nothing was logged; with a goal the step
  // follows the ratio to it (darker reads as more energy, capped past
  // 1.2×); without one, every logged day lights the same.
  const level = (dayKey: string): number => {
    const t = totalsByDay.get(dayKey);
    if (!t) return 0;
    if (goal == null || goal <= 0) return 1;
    const r = t.kcal / goal;
    if (r < 0.5) return 1;
    if (r < 0.85) return 2;
    if (r < 1.2) return 3;
    return 4;
  };

  return (
    <div
      className="heatmap"
      role="img"
      aria-label={`Logged days over the last ${HEATMAP_WEEKS} weeks`}
    >
      {/* The months row and the week grid share one horizontal scroller: on
          a phone the 26-week grid (≈450 px) would overflow the card, so it
          scrolls in place instead — and because both rows live in the same
          container, the month labels stay aligned with their columns as it
          moves. */}
      <div className="heatmap-scroll">
        <div className="heatmap-months" aria-hidden="true">
          {monthLabels.map((m, i) => (
            <span className="heatmap-month" key={i}>
              {m}
            </span>
          ))}
        </div>
        <div className="heatmap-weeks">
          {/* The day-of-week gutter: Mon, Wed, Fri — the calendar apps' habit. */}
          <div className="heatmap-dows" aria-hidden="true">
            {['', '', 'Mon', '', 'Wed', '', 'Fri'].map((d, i) => (
              <span key={i}>{d}</span>
            ))}
          </div>
          {weeks.map((week, wi) => (
            <div className="heatmap-col" key={wi}>
              {week.map((dayKey) => {
                const t = totalsByDay.get(dayKey);
                const future = dayKey > today;
                return (
                  <span
                    key={dayKey}
                    className={`h-cell l${level(dayKey)}${dayKey === today ? ' is-today' : ''}${future ? ' is-future' : ''}`}
                    title={
                      future
                        ? undefined
                        : t
                          ? `${dayLabel(dayKey)} — ${fmtKcal(t.kcal)} kcal${goal ? ` (${Math.round((t.kcal / goal) * 100)}% of goal)` : ''}`
                          : `${dayLabel(dayKey)} — nothing logged`
                    }
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="heatmap-legend" aria-hidden="true">
        <span>Less</span>
        {[0, 1, 2, 3, 4].map((lv) => (
          <span className={`h-cell l${lv}`} key={lv} />
        ))}
        <span>More</span>
      </div>
    </div>
  );
}

export function TrendsPage() {
  const { intakes, activities, weights, goals } = useRecords();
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
      totalsByDay,
    };
  }, [intakes, activities, weights, range]);

  const rate = data.projection;
  // The heatmap tints against the synced daily-kcal goal, when there is
  // one — the same snapshot the diary's ring rides on.
  const goal =
    goals?.payload.kcalGoal != null && goals.payload.kcalGoal > 0
      ? goals.payload.kcalGoal
      : null;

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

      {/* The heatmap: the streak's shape over half a year, one cell per
          day, tinted against the synced goal. */}
      <div className="card">
        <div className="card-head">
          <h3>Consistency</h3>
          <span className="badge">last {HEATMAP_WEEKS} weeks</span>
        </div>
        <StreakHeatmap totalsByDay={data.totalsByDay} goal={goal} />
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
        {data.weightPoints.length < 2 ? (
          <div className="empty small">
            Log at least two entries in this range to see the trend.
          </div>
        ) : (
          <WeightTrendChart
            points={data.weightPoints}
            windowStart={data.windowStart}
            windowDays={data.windowDays}
          />
        )}
      </div>

      {loggingWeight ? (
        <WeightEditor initial={null} onClose={() => setLoggingWeight(false)} />
      ) : null}
    </>
  );
}