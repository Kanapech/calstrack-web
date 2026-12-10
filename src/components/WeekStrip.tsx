import { useMemo } from 'react';
import { dayLabel, fmtKcal, shiftDayKey, weekdayShort } from '../lib/format';

/** What one day of the week strip adds up to. */
export interface WeekDayStat {
  /** The day's energy, in kcal. */
  kcal: number;
  /** Whether any entry reported energy — a logged day without one shows
   * "—" instead of a misleading 0, the phone app's rule. */
  energyReported: boolean;
  /** How many entries the day logged. */
  count: number;
}

/**
 * The seven-day strip above a day's page: the selected day in the middle,
 * three each side, each cell carrying what its day logged. Click any cell
 * to travel; today keeps its dot, selected or not. Days with nothing
 * logged stay blank. The diary fills it from intakes, the activities page
 * from burned energy — same shape, same mechanism.
 */
export function WeekStrip({
  day,
  today,
  onDay,
  stats,
}: {
  day: string;
  today: string;
  onDay: (day: string) => void;
  /** Each day's numbers, keyed by day key; days without an entry show blank. */
  stats: Map<string, WeekDayStat>;
}) {
  // The seven days: the selected one in the middle, so navigating slides
  // the window instead of jumping it.
  const days = useMemo(() => {
    const start = shiftDayKey(day, -3);
    return Array.from({ length: 7 }, (_, i) => shiftDayKey(start, i));
  }, [day]);

  return (
    <div className="week-strip" role="group" aria-label="Week navigation">
      {days.map((d) => {
        const stat = stats.get(d);
        const logged = (stat?.count ?? 0) > 0 && stat != null;
        return (
          <button
            key={d}
            type="button"
            className={`week-cell${d === day ? ' is-selected' : ''}${d === today ? ' is-today' : ''}`}
            onClick={() => onDay(d)}
            aria-current={d === day ? 'date' : undefined}
            aria-label={
              logged && stat
                ? `${dayLabel(d)}, ${fmtKcal(stat.kcal)} kcal`
                : `${dayLabel(d)}, nothing logged`
            }
          >
            <span className="week-cell-dow">{weekdayShort(d)}</span>
            <span className="week-cell-num">{Number(d.slice(8, 10))}</span>
            <span className="week-cell-kcal">
              {logged && stat
                ? stat.energyReported
                  ? fmtKcal(stat.kcal)
                  : '—'
                : ''}
            </span>
          </button>
        );
      })}
    </div>
  );
}