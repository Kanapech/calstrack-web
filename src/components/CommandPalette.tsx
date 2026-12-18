import { useEffect, useMemo, useRef, useState } from 'react';
import { useDismiss } from '../lib/useDismiss';
import { ClearableInput } from './ui';

/**
 * One entry of the palette: a label, an optional right-hand hint, the
 * group it belongs under, and what running it does. Groups keep their
 * first-appearance order; the idle view limits the long groups (foods) so
 * the commands stay what the eye lands on.
 */
export interface PaletteCommand {
  id: string;
  label: string;
  hint?: string;
  group: string;
  run: () => void;
}

/** How many entries each group contributes while no query is typed. */
const IDLE_GROUP_LIMITS: Record<string, number> = {
  Foods: 6,
};

/** Hard cap on matches while filtering, so a one-letter query stays a list. */
const MATCHES_LIMIT = 40;

/**
 * The Ctrl/⌘+K quick-open: type to filter pages, days, actions and known
 * foods, ↑/↓ to walk the matches, ↵ to run one. The panel is its own layer
 * above the dialogs — outside clicks and Escape dismiss it through
 * useDismiss, the pickers' rule — and its input keeps every keystroke, so
 * the pages' shortcuts sit the palette out on their own.
 */
export function CommandPalette({
  commands,
  onClose,
}: {
  commands: PaletteCommand[];
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useDismiss(true, rootRef, onClose);

  const q = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!q) {
      // Idle: the long groups (foods) contribute only a taste.
      const out: PaletteCommand[] = [];
      const perGroup = new Map<string, number>();
      for (const c of commands) {
        const limit = IDLE_GROUP_LIMITS[c.group] ?? Infinity;
        const n = perGroup.get(c.group) ?? 0;
        if (n < limit) {
          out.push(c);
          perGroup.set(c.group, n + 1);
        }
      }
      return out;
    }
    return commands
      .filter(
        (c) =>
          c.label.toLowerCase().includes(q) ||
          (c.hint?.toLowerCase().includes(q) ?? false),
      )
      .slice(0, MATCHES_LIMIT);
  }, [commands, q]);

  // The groups in first-appearance order, so Pages/Diary/Actions/Foods keep
  // their meaning however the filter reorders things inside them.
  const groups = useMemo(() => {
    const out: { group: string; items: PaletteCommand[] }[] = [];
    for (const c of matches) {
      let g = out.find((x) => x.group === c.group);
      if (!g) {
        g = { group: c.group, items: [] };
        out.push(g);
      }
      g.items.push(c);
    }
    return out;
  }, [matches]);

  // The flat walk order the arrow keys move through.
  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  // Keep the active row in view as the arrows walk.
  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-idx="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function run(c: PaletteCommand | undefined) {
    if (!c) return;
    onClose();
    c.run();
  }

  return (
    <div className="palette-scrim">
      <div className="palette" ref={rootRef} role="dialog" aria-label="Quick open">
        <ClearableInput
          className="palette-input"
          type="text"
          placeholder="Type a command or search foods…"
          value={query}
          autoFocus
          onChange={(e) => {
            setQuery(e.target.value);
            // A new query restarts the walk at the top.
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((i) =>
                flat.length === 0 ? 0 : (i + 1) % flat.length,
              );
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((i) =>
                flat.length === 0 ? 0 : (i - 1 + flat.length) % flat.length,
              );
            } else if (e.key === 'Enter') {
              e.preventDefault();
              run(flat[active]);
            }
          }}
        />
        <div className="palette-list" ref={listRef}>
          {groups.length === 0 ? (
            <div className="palette-empty">No matches.</div>
          ) : (
            groups.map((g) => (
              <div className="palette-group" key={g.group}>
                <div className="palette-group-label">{g.group}</div>
                {g.items.map((c) => {
                  const idx = flat.indexOf(c);
                  return (
                    <button
                      type="button"
                      key={c.id}
                      data-idx={idx}
                      className={`palette-item${idx === active ? ' is-active' : ''}`}
                      onMouseEnter={() => setActive(idx)}
                      onClick={() => run(c)}
                    >
                      <span className="palette-item-label">{c.label}</span>
                      {c.hint ? (
                        <span className="palette-item-hint">{c.hint}</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
        <div className="palette-foot" aria-hidden="true">
          <span>↑↓ move</span>
          <span>↵ run</span>
          <span>esc close</span>
        </div>
      </div>
    </div>
  );
}