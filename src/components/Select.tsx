import { useEffect, useRef, useState } from 'react';
import { CheckIcon, ChevronDownIcon } from './icons';

interface SelectProps<T extends string> {
  /** Value of the currently selected option. */
  value: T;
  /** The fixed choice set. */
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  /** Popover side: 'right' suits page headers, 'left' form fields. */
  align?: 'left' | 'right';
  ariaLabel?: string;
  disabled?: boolean;
}

/**
 * Themed stand-in for <select>: the same button + popover pattern as the
 * DatePicker and TimePicker, with a scrollable option list for choice sets
 * too long for pill segments. Escape closes only the list (a modal
 * underneath stays open) and focus returns to the trigger after picking.
 */
export function Select<T extends string>({
  value,
  options,
  onChange,
  align = 'right',
  ariaLabel,
  disabled = false,
}: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const entryRef = useRef<HTMLButtonElement>(null);

  const selIdx = options.findIndex((o) => o.value === value);
  // The option that takes focus when the list opens: the selection, or the
  // first entry when the current value is not among the options.
  const entryIdx = selIdx === -1 ? 0 : selIdx;

  // Close on outside click, Escape, or focus leaving the widget while open.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // The list is the topmost layer: consume Escape so a modal or dialog
      // underneath does not also close (its listener sits on window).
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    const onFocusOut = (e: FocusEvent) => {
      if (!rootRef.current?.contains(e.relatedTarget as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    document.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, [open]);

  // Focus the entry option when the list opens; focus() also scrolls it
  // into view for long lists.
  useEffect(() => {
    if (open) entryRef.current?.focus();
  }, [open]);

  function pick(next: T) {
    onChange(next);
    setOpen(false);
    triggerRef.current?.focus();
  }

  /** Arrow keys walk the option list; Home/End jump to its ends. */
  function moveFocus(key: string) {
    const btns = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [],
    );
    if (btns.length === 0) return;
    const i = btns.indexOf(document.activeElement as HTMLButtonElement);
    let next: number;
    switch (key) {
      case 'ArrowDown':
        next = i < 0 ? 0 : Math.min(i + 1, btns.length - 1);
        break;
      case 'ArrowUp':
        next = i < 0 ? btns.length - 1 : Math.max(i - 1, 0);
        break;
      case 'Home':
        next = 0;
        break;
      default:
        next = btns.length - 1;
        break;
    }
    btns[next]?.focus();
  }

  const current = selIdx === -1 ? null : options[selIdx];

  return (
    <div className="select-picker" ref={rootRef}>
      <button
        type="button"
        className="date-input"
        ref={triggerRef}
        onClick={() => setOpen(!open)}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
      >
        <span>{current ? current.label : value}</span>
        <ChevronDownIcon />
      </button>
      {open ? (
        <div
          className={`date-popover select-pop${
            align === 'left' ? ' align-left' : ''
          }`}
          role="listbox"
          aria-label={ariaLabel}
          ref={listRef}
          onKeyDown={(e) => {
            if (
              e.key === 'ArrowDown' ||
              e.key === 'ArrowUp' ||
              e.key === 'Home' ||
              e.key === 'End'
            ) {
              e.preventDefault();
              moveFocus(e.key);
            }
          }}
        >
          {options.map((opt, i) => {
            const selected = i === selIdx;
            return (
              <button
                type="button"
                key={opt.value}
                role="option"
                aria-selected={selected}
                ref={i === entryIdx ? entryRef : undefined}
                className={`select-option${selected ? ' selected' : ''}`}
                onClick={() => pick(opt.value)}
              >
                <span>{opt.label}</span>
                {selected ? <CheckIcon width={14} height={14} /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}