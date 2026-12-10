import type { ReactNode } from 'react';
import type { MacroChip } from '../lib/macroChips';

/**
 * The three macros as scannable chips — the diary rows' pattern — so the
 * numbers read at a glance wherever they appear (see lib/macroChips.ts for
 * building the chips). Unreported macros are dropped, never shown as a 0.
 * `prefix` renders first inside the tray (the meal line's scaled kcal chip,
 * which carries no macro dot).
 */
export function MacroChips({
  chips,
  prefix,
}: {
  chips: readonly MacroChip[];
  prefix?: ReactNode;
}) {
  const shown = chips.filter((c) => c.reported !== false);
  if (shown.length === 0 && prefix == null) return null;
  return (
    <span className="macro-chips">
      {prefix}
      {shown.map((c) => (
        <span className="macro-chip" key={c.macro}>
          <span className={`macro-dot ${c.macro}`} aria-hidden="true" />
          <span>
            <b>{c.value}</b>
            {c.unit != null ? ` ${c.unit}` : ''} {c.label}
          </span>
        </span>
      ))}
    </span>
  );
}