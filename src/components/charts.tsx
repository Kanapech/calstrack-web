/**
 * Two small hand-rolled SVG charts, the Trends page's no-chart-library
 * pattern: colors come from CSS variables, so both themes and the user's
 * accent tint apply for free.
 */

import { fmtKcal } from '../lib/format';

/**
 * The daily kcal goal ring — the phone Home gauge's web counterpart: a
 * muted track, a round-capped progress arc, the number in the middle. The
 * arc fills with the net energy (intake minus burned) against the goal and
 * the center shows what is left of the goal; over the goal the number
 * flips to the danger color and the arc runs full, the way the phone's
 * gauge does.
 */
export function KcalGoalRing({
  kcal,
  burned,
  goal,
}: {
  kcal: number;
  burned: number;
  goal: number;
}) {
  const SIZE = 120;
  const C = SIZE / 2;
  const R = 52;
  const SW = 11;
  const circ = 2 * Math.PI * R;
  const net = kcal - burned;
  const percent = goal > 0 ? Math.min(Math.max(net / goal, 0), 1) : 0;
  const left = goal - net;
  const over = left < 0;

  return (
    <div
      className={`kcal-ring${over ? ' is-over' : ''}`}
      role="img"
      aria-label={
        over
          ? `${fmtKcal(kcal)} kcal logged against a ${fmtKcal(goal)} kcal goal — ${fmtKcal(-left)} kcal over`
          : `${fmtKcal(kcal)} kcal logged against a ${fmtKcal(goal)} kcal goal — ${fmtKcal(left)} kcal left`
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
        <div className="value">{fmtKcal(over ? -left : left)}</div>
        <div className="label">{over ? 'kcal over' : 'kcal left'}</div>
      </div>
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
  const SIZE = 110;
  const C = SIZE / 2;
  const R = 40;
  const SW = 19;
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
      width={SIZE}
      height={SIZE}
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