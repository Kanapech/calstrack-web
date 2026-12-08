// Pure helpers behind the Trends cards — the web ports of the phone app's
// trends_calc.dart (plus its CalendarDayCalc day arithmetic), re-keyed onto
// the yyyy-MM-dd strings the rest of this app uses for days.

import { shiftDayKey } from './format';

/**
 * Whole calendar days from `a` to `b`; negative when `b` precedes `a`. Only
 * the year/month/day halves are read, and both are rebuilt in UTC where
 * every day is exactly 24 hours, so a daylight-saving transition can never
 * shave a day off the count (the phone's CalendarDayCalc.daysBetween, #1207).
 */
export function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

/**
 * Current and longest run of logged days within `windowStart`..`today`
 * (both inclusive). A day missing from `loggedDays` — off-track or simply
 * untracked — breaks the run. `current` counts the run ending at `today`;
 * if today is not logged it is 0.
 *
 * The phone's version takes the set of goal-based "on-track" days; the sync
 * wire carries no goals, so the web hands in the set of days with any food
 * logged instead.
 */
export function streakStats(
  loggedDays: Set<string>,
  windowStart: string,
  today: string,
): { current: number; longest: number } {
  const total = daysBetween(windowStart, today);
  if (total < 0) return { current: 0, longest: 0 };

  let longest = 0;
  let run = 0;
  for (let i = 0; i <= total; i++) {
    if (loggedDays.has(shiftDayKey(windowStart, i))) {
      run++;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
  }

  let current = 0;
  for (let i = 0; i <= total; i++) {
    if (!loggedDays.has(shiftDayKey(today, -i))) break;
    current++;
  }

  return { current, longest };
}

/**
 * Linear trend through weight `points` (ascending by day): the
 * least-squares slope in kg per week. Null with fewer than two points —
 * there is no line to draw through a single reading.
 *
 * The phone's weightProjection also estimates weeks-to-target, but no target
 * weight exists on the sync wire, so the web shows the rate alone.
 */
export function weightProjection(
  points: { day: string; kg: number }[],
): number | null {
  if (points.length < 2) return null;

  const n = points.length;
  const first = points[0].day;
  const xs: number[] = [];
  const ys: number[] = [];
  let sumX = 0;
  let sumY = 0;
  for (const p of points) {
    const x = daysBetween(first, p.day);
    xs.push(x);
    ys.push(p.kg);
    sumX += x;
    sumY += p.kg;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let numerator = 0;
  let denominator = 0;
  for (let i = 0; i < n; i++) {
    numerator += (xs[i] - meanX) * (ys[i] - meanY);
    denominator += (xs[i] - meanX) * (xs[i] - meanX);
  }
  const slopePerDay = denominator === 0 ? 0 : numerator / denominator;
  return slopePerDay * 7;
}