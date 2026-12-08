import { useEffect, useMemo, useRef, useState } from 'react';
import { localDayKey } from '../lib/protocol';
import { CalendarIcon } from './icons';

/** Monday-first weekday labels for the current locale. 2024-01-01 was a Monday. */
const WEEKDAY_LABELS = Array.from({ length: 7 }, (_, i) =>
  new Date(2024, 0, 1 + i).toLocaleDateString(undefined, { weekday: 'short' }),
);

function dayKey(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function formatDay(value: string): string {
  const [y, m, d] = value.split('-').map(Number);
  if (!y || !m || !d) return 'Pick a date';
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

interface DatePickerProps {
  /** Selected day as yyyy-MM-dd. */
  value: string;
  onChange: (day: string) => void;
  /** Popover side: 'right' suits page headers, 'left' form fields. */
  align?: 'left' | 'right';
  disabled?: boolean;
}

/**
 * Themed stand-in for <input type="date">: the native widget is browser
 * chrome we cannot restyle, so this is a button plus a small calendar
 * popover that follows the app's design system.
 */
export function DatePicker({
  value,
  onChange,
  align = 'right',
  disabled = false,
}: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => {
    const [y, m] = value.split('-').map(Number);
    return { y: y || new Date().getFullYear(), m: (m || 1) - 1 };
  });
  const rootRef = useRef<HTMLDivElement>(null);
  const today = localDayKey(new Date());

  // Close on outside click or Escape while open.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // The popover is the topmost layer: consume Escape so a modal or
      // dialog underneath does not also close (its listener sits on window).
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Six weeks of days covering the viewed month, Monday-first.
  const cells = useMemo(() => {
    const offset = (new Date(view.y, view.m, 1).getDay() + 6) % 7;
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(view.y, view.m, 1 - offset + i);
      return {
        key: dayKey(d.getFullYear(), d.getMonth(), d.getDate()),
        day: d.getDate(),
        inMonth: d.getMonth() === view.m,
      };
    });
  }, [view]);

  function toggle() {
    if (!open) {
      // Jump the viewed month to the selection when opening.
      const [y, m] = value.split('-').map(Number);
      if (y && m) setView({ y, m: m - 1 });
    }
    setOpen(!open);
  }

  return (
    <div className="date-picker" ref={rootRef}>
      <button
        type="button"
        className="date-input"
        onClick={toggle}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Pick a date"
      >
        <span>{formatDay(value)}</span>
        <CalendarIcon />
      </button>
      {open ? (
        <div
          className={`date-popover${align === 'left' ? ' align-left' : ''}`}
          role="dialog"
          aria-label="Choose date"
        >
          <div className="date-pop-head">
            <button
              type="button"
              className="date-pop-nav"
              title="Previous month"
              onClick={() =>
                setView(({ y, m }) => (m === 0 ? { y: y - 1, m: 11 } : { y, m: m - 1 }))
              }
            >
              ‹
            </button>
            <span className="date-pop-title">
              {new Date(view.y, view.m, 1).toLocaleDateString(undefined, {
                month: 'long',
                year: 'numeric',
              })}
            </span>
            <button
              type="button"
              className="date-pop-nav"
              title="Next month"
              onClick={() =>
                setView(({ y, m }) => (m === 11 ? { y: y + 1, m: 0 } : { y, m: m + 1 }))
              }
            >
              ›
            </button>
          </div>
          <div className="date-grid">
            {WEEKDAY_LABELS.map((w) => (
              <span className="date-weekday" key={w}>
                {w}
              </span>
            ))}
            {cells.map((c) => (
              <button
                type="button"
                key={c.key}
                className={`date-cell${c.inMonth ? '' : ' dim'}${
                  c.key === today ? ' today' : ''
                }${c.key === value ? ' selected' : ''}`}
                onClick={() => {
                  onChange(c.key);
                  setOpen(false);
                }}
              >
                {c.day}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}