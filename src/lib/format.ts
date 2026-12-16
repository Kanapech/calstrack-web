import { localDayKey } from './protocol';

/** Trimmed decimal rendering: 12.0 → "12", 12.5 → "12.5", null → "—". */
export function fmtNum(n: number | null | undefined, maxDecimals = 1): string {
  if (n == null || !Number.isFinite(n)) return '—';
  const factor = 10 ** maxDecimals;
  return String(Math.round(n * factor) / factor);
}

/** Whole-kcal rendering with the browser's thousands grouping. */
export function fmtKcal(n: number): string {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(
    Math.round(n),
  );
}

/** "Today" / "Yesterday" / "Mon, Dec 7, 2026" for a yyyy-MM-dd key. */
export function dayLabel(dayKey: string): string {
  const today = localDayKey(new Date());
  if (dayKey === today) return 'Today';
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (dayKey === localDayKey(yesterday)) return 'Yesterday';
  const [y, m, d] = dayKey.split('-').map(Number);
  if (!y || !m || !d) return dayKey;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/** yyyy-MM-dd key shifted by whole days (negative deltas go back). */
export function shiftDayKey(dayKey: string, delta: number): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  return localDayKey(new Date(y, m - 1, d + delta));
}

/** The short weekday name ("Mon") for a day key. Parsed at local noon so
 *  the calendar day never shifts across a timezone boundary. */
export function weekdayShort(dayKey: string): string {
  const [y, m, d] = dayKey.split('-').map(Number);
  if (!y || !m || !d) return dayKey;
  return new Date(y, m - 1, d, 12).toLocaleDateString(undefined, {
    weekday: 'short',
  });
}

/** Tolerant number parsing: empty/invalid → null, comma decimals allowed. */
export function parseNumInput(s: string): number | null {
  const cleaned = s.trim().replace(',', '.');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** The clock range "9:30-10:15" an imported session spans, derived from the
 * stored start moment and its exact duration (end = start + round(duration
 * × 60) seconds, the phone's derivation) — or null when the pair does not
 * read as a range: an unparseable start, or an end that lands on or before
 * the start. Times render in the browser's locale, like the phone's
 * DateFormat.jm. */
export function clockRange(
  startIso: string,
  durationMin: number,
): string | null {
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime())) return null;
  const end = new Date(start.getTime() + Math.round(durationMin * 60) * 1000);
  if (end.getTime() <= start.getTime()) return null;
  const fmt = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${fmt.format(start)}-${fmt.format(end)}`;
}