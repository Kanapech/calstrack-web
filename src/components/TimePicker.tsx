import { useEffect, useRef, useState } from 'react';
import { ClockIcon } from './icons';

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

interface TimePickerProps {
  /** Selected time as HH:mm in 24-hour form (the wire format CalsTrack stores). */
  value: string;
  onChange: (time: string) => void;
  /** Popover side: 'right' suits page headers, 'left' form fields. */
  align?: 'left' | 'right';
}

/**
 * Themed stand-in for <input type="time">: the same button + popover
 * pattern as the DatePicker, with scrollable hour/minute columns. Tapping
 * an hour keeps the popover open; tapping a minute (or "Now") finalises
 * the selection and closes it.
 */
export function TimePicker({
  value,
  onChange,
  align = 'right',
}: TimePickerProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const hourSelRef = useRef<HTMLButtonElement>(null);
  const minSelRef = useRef<HTMLButtonElement>(null);

  const [hStr, mStr] = value.split(':');
  const hour = Number(hStr) || 0;
  const minute = Number(mStr) || 0;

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

  // Bring the selected entries into view when the popover opens.
  useEffect(() => {
    if (!open) return;
    hourSelRef.current?.scrollIntoView({ block: 'nearest' });
    minSelRef.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);

  function pick(h: number, m: number, close: boolean) {
    onChange(`${pad(h)}:${pad(m)}`);
    if (close) setOpen(false);
  }

  function now() {
    const d = new Date();
    pick(d.getHours(), d.getMinutes(), true);
  }

  return (
    <div className="time-picker" ref={rootRef}>
      <button
        type="button"
        className="date-input"
        onClick={() => setOpen(!open)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Pick a time"
      >
        <span>
          {pad(hour)}:{pad(minute)}
        </span>
        <ClockIcon />
      </button>
      {open ? (
        <div
          className={`date-popover time-pop${
            align === 'left' ? ' align-left' : ''
          }`}
          role="dialog"
          aria-label="Choose time"
        >
          <div className="date-pop-head">
            <span className="date-pop-title">
              {pad(hour)}:{pad(minute)}
            </span>
            <button type="button" className="time-now" onClick={now}>
              Now
            </button>
          </div>
          <div className="time-col-heads" aria-hidden="true">
            <span>Hour</span>
            <span>Min</span>
          </div>
          <div className="time-cols">
            <div className="time-col" role="listbox" aria-label="Hour">
              {HOURS.map((h) => (
                <button
                  type="button"
                  key={h}
                  ref={h === hour ? hourSelRef : undefined}
                  className={`time-cell${h === hour ? ' selected' : ''}`}
                  onClick={() => pick(h, minute, false)}
                >
                  {pad(h)}
                </button>
              ))}
            </div>
            <div className="time-col" role="listbox" aria-label="Minute">
              {MINUTES.map((m) => (
                <button
                  type="button"
                  key={m}
                  ref={m === minute ? minSelRef : undefined}
                  className={`time-cell${m === minute ? ' selected' : ''}`}
                  onClick={() => pick(hour, m, true)}
                >
                  {pad(m)}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}