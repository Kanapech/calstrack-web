/**
 * The app's hand-rolled SVG charts, the no-chart-library pattern: colors
 * come from CSS variables, so both themes and the user's accent tint apply
 * for free.
 */

import { dayLabel, fmtKcal, fmtNum } from '../lib/format';
import { daysBetween } from '../lib/trendsCalc';
import { LineChart } from './LineChart';

/**
 * The daily kcal goal ring — the phone Home gauge's web counterpart and
 * the day's main value. The arc fills with the net energy (intake minus
 * burned) against the goal; the center stacks the whole story: the eaten
 * kcal of the goal on top, the kcal left in the middle as the hero, and
 * the burned kcal beneath it. Over the goal the number flips to the
 * danger color and the arc runs full, the way the phone's gauge does.
 *
 * `countBurned` decides whether the burned energy joins the subtraction:
 * on, the hero is net (eaten − burned) against the goal; off, the ring
 * reads gross intake against the goal and the burned line stays purely
 * informational. The phone's switch rides this.
 */
export function KcalGoalRing({
  kcal,
  burned,
  goal,
  countBurned,
}: {
  kcal: number;
  burned: number;
  goal: number;
  countBurned: boolean;
}) {
  const SIZE = 160;
  const C = SIZE / 2;
  const R = 70;
  const SW = 14;
  const circ = 2 * Math.PI * R;
  const net = countBurned ? kcal - burned : kcal;
  const percent = goal > 0 ? Math.min(Math.max(net / goal, 0), 1) : 0;
  const left = goal - net;
  const over = left < 0;

  return (
    <div
      className={`kcal-ring${over ? ' is-over' : ''}`}
      role="img"
      aria-label={
        `${fmtKcal(kcal)} kcal logged${
          burned > 0 ? `, ${fmtKcal(burned)} burned` : ''
        } against a ${fmtKcal(goal)} kcal goal — ${
          over ? `${fmtKcal(-left)} kcal over` : `${fmtKcal(left)} kcal left`
        }`
      }
    >
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        width={SIZE}
        height={SIZE}
        aria-hidden="true"
      >
        <circle
          cx={C}
          cy={C}
          r={R}
          fill="none"
          stroke="var(--surface-2)"
          strokeWidth={SW}
        />
        {percent > 0 ? (
          <circle
            cx={C}
            cy={C}
            r={R}
            fill="none"
            stroke={over ? 'var(--danger)' : 'var(--accent)'}
            strokeWidth={SW}
            strokeLinecap="round"
            strokeDasharray={`${circ * percent} ${circ}`}
            transform={`rotate(-90 ${C} ${C})`}
          />
        ) : null}
      </svg>
      <div className="center">
        <div className="top">
          {fmtKcal(kcal)} / {fmtKcal(goal)} kcal
        </div>
        <div className="value">{fmtKcal(over ? -left : left)}</div>
        <div className="label">{over ? 'kcal over' : 'kcal left'}</div>
        {burned > 0 ? (
          <div className="burned">−{fmtKcal(burned)} burned</div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * One macro's ring — the diary's carbs/fat/protein numbers as circles:
 * grams against the macro's gram goal (the phone's MacroCalc — kcal goal
 * times the split percentage over the 4/4/9 kcal per gram), the grams in
 * the middle, the goal under the label. An unreported macro keeps an
 * empty ring and a dash — never a misleading 0 (the phone's #1474 rule).
 */
export function MacroRing({
  label,
  grams,
  goal,
  reported,
  color,
}: {
  label: string;
  grams: number;
  goal: number;
  reported: boolean;
  color: string;
}) {
  const SIZE = 120;
  const C = SIZE / 2;
  const R = 52;
  const SW = 10;
  const circ = 2 * Math.PI * R;
  const percent =
    reported && goal > 0 ? Math.min(Math.max(grams / goal, 0), 1) : 0;

  return (
    <div className="macro-ring">
      <div
        className="ring"
        role="img"
        aria-label={
          reported
            ? `${fmtNum(grams)} of ${fmtNum(goal)} g ${label} goal`
            : `${label}: not reported today`
        }
      >
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          width={SIZE}
          height={SIZE}
          aria-hidden="true"
        >
          <circle
            cx={C}
            cy={C}
            r={R}
            fill="none"
            stroke="var(--surface-2)"
            strokeWidth={SW}
          />
          {percent > 0 ? (
            <circle
              cx={C}
              cy={C}
              r={R}
              fill="none"
              stroke={color}
              strokeWidth={SW}
              strokeLinecap="round"
              strokeDasharray={`${circ * percent} ${circ}`}
              transform={`rotate(-90 ${C} ${C})`}
            />
          ) : null}
        </svg>
        <div className="center">
          <div className="value">
            {reported ? fmtNum(grams) : '—'} <small>g</small>
          </div>
        </div>
      </div>
      <div className="label">{label}</div>
      {reported && goal > 0 ? (
        <div className="goal">of {fmtNum(goal)} g</div>
      ) : null}
    </div>
  );
}

/**
 * The macro split as a camembert: carbs, protein and fat as segments of
 * one ring, in the app's macro colors. The caller guarantees the three
 * fractions are present and add up to ~1 — the goal settings'
 * all-three-or-none rule — so the ring always closes.
 */
export function MacroCamembert({
  carbs,
  protein,
  fat,
}: {
  carbs: number;
  protein: number;
  fat: number;
}) {
  const SIZE = 180;
  const C = SIZE / 2;
  const R = 66;
  const SW = 30;
  // Rendered a step larger than the viewBox's scale: the contour disc
  // made the wheel read smaller than its neighbours, so the display size
  // carries it — the geometry above is untouched.
  const DISPLAY = 200;
  const circ = 2 * Math.PI * R;
  const segments = [
    { key: 'carbs', label: 'carbs', value: carbs, color: 'var(--macro-carbs)' },
    {
      key: 'protein',
      label: 'protein',
      value: protein,
      color: 'var(--macro-protein)',
    },
    { key: 'fat', label: 'fat', value: fat, color: 'var(--macro-fat)' },
  ];
  // Each segment is a dash of the ring's circumference; the offset walks
  // the start of the next dash to where the previous one ended, and the
  // -90° rotation puts the first segment at 12 o'clock.
  let offset = 0;
  return (
    <svg
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      width={DISPLAY}
      height={DISPLAY}
      role="img"
      aria-label={`Macro split: ${segments
        .map((s) => `${Math.round(s.value * 100)}% ${s.label}`)
        .join(', ')}`}
    >
      {segments.map((s) => {
        const len = s.value * circ;
        const start = offset;
        offset += len;
        return (
          <circle
            key={s.key}
            cx={C}
            cy={C}
            r={R}
            fill="none"
            stroke={s.color}
            strokeWidth={SW}
            strokeDasharray={`${len} ${circ - len}`}
            strokeDashoffset={-start}
            transform={`rotate(-90 ${C} ${C})`}
          >
            <title>{`${Math.round(s.value * 100)}% ${s.label}`}</title>
          </circle>
        );
      })}
    </svg>
  );
}

/**
 * Weight entries inside a window, one calendar day per x unit and a dot on
 * each reading — the phone's WeightTrendChart. The Trends and Weight pages
 * draw their weight trend through this one chart, so the same readings look
 * the same wherever they are shown. Hovering a reading lights its crosshair
 * and raises the tooltip with the day and the kilogram value.
 */
export function WeightTrendChart({
  points,
  windowStart,
  windowDays,
}: {
  /** The readings, ascending by day. */
  points: { day: string; kg: number }[];
  windowStart: string;
  windowDays: number;
}) {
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
  const dotR = points.length <= 60 ? 3 : 1.5;

  return (
    <LineChart
      points={points.map((p) => ({ x: x(p.day), y: y(p.kg) }))}
      width={W}
      height={H}
      pad={PAD}
      dotR={dotR}
      ariaLabel="Weight trend"
      tooltip={(i) => (
        <>
          <span>{dayLabel(points[i].day)}</span>
          <span>
            <b>{fmtNum(points[i].kg)}</b> kg
          </span>
        </>
      )}
    >
      <text x={PAD} y={PAD - 2} fontSize="11" fill="var(--muted)">
        {fmtNum(max)} kg
      </text>
      <text x={PAD} y={H - 2} fontSize="11" fill="var(--muted)">
        {fmtNum(min)} kg
      </text>
    </LineChart>
  );
}