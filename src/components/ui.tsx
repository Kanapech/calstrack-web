import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from '../lib/theme';
import { MoonIcon, SunIcon } from './icons';

// Escape closes only the topmost dialog: modals can stack (e.g. a confirm
// dialog over an editor), and every mounted Modal would otherwise react
// to the same keypress.
const modalStack: number[] = [];
let nextModalId = 1;

export function Modal({
  title,
  ariaLabel,
  wide = false,
  headerActions,
  onClose,
  children,
  className,
}: {
  /** Visible dialog heading. Omit it when the content presents its own
   * title — the nutrition modal's item header does — and name the dialog
   * with `ariaLabel` instead. */
  title?: string;
  /** Accessible name for a dialog without a visible heading. */
  ariaLabel?: string;
  /** Roomier dialog for content-heavy presentations, like the nutrition
   * modal's item page. */
  wide?: boolean;
  /** Controls beside the dialog heading — actions that belong to the
   * dialog's identity rather than its content, like the recipe editor's
   * nutrition-facts button. Rendered in a header row with the title. */
  headerActions?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** Extra class on the dialog box itself — the editors use it to open the
   * dialog up into the two-pane split on wide screens. */
  className?: string;
}) {
  const [id] = useState(() => nextModalId++);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    modalStack.push(id);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && modalStack[modalStack.length - 1] === id) {
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const i = modalStack.lastIndexOf(id);
      if (i !== -1) modalStack.splice(i, 1);
    };
  }, [id]);

  // Portalled to <body>: ancestors like the topbar use backdrop-filter,
  // which would otherwise become the containing block for this fixed
  // overlay and trap it inside the header strip.
  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`modal${wide ? ' modal-wide' : ''}${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel ?? title}
      >
        {headerActions ? (
          <div className="modal-head">
            {title ? <h3>{title}</h3> : null}
            <div className="modal-head-actions">{headerActions}</div>
          </div>
        ) : title ? (
          <h3>{title}</h3>
        ) : null}
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

/**
 * Themed pill radio group, the web counterpart of the phone app's
 * ChoiceChips/segmented selectors. Native <select> is browser chrome we
 * cannot restyle, so small fixed choice sets (meal type, unit) use this.
 */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  compact,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  ariaLabel?: string;
  compact?: boolean;
}) {
  return (
    <div
      className={`segmented${compact ? ' segmented-compact' : ''}`}
      role="radiogroup"
      aria-label={ariaLabel}
    >
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          role="radio"
          aria-checked={value === opt.value}
          className={`seg-option${value === opt.value ? ' active' : ''}`}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

export function Banner({
  kind,
  children,
}: {
  kind: 'error' | 'warn' | 'info';
  children: ReactNode;
}) {
  return <div className={`banner banner-${kind}`}>{children}</div>;
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

/**
 * One label/value pair inside a `.totals` grid; `primary` gives the grid's
 * headline value the accent treatment. `unit` renders as the small muted
 * suffix ("kcal", "g", "kg", "min") the grids' values carry.
 */
export function TotalItem({
  label,
  value,
  unit,
  primary = false,
}: {
  label: string;
  value: ReactNode;
  /** Small unit suffix; omit when the value speaks for itself. */
  unit?: string;
  primary?: boolean;
}) {
  return (
    <div className={`total-item${primary ? ' is-primary' : ''}`}>
      <div className="label">{label}</div>
      <div className="value">
        {value} {unit != null ? <small>{unit}</small> : null}
      </div>
    </div>
  );
}

export function Spinner() {
  return <div className="spinner" />;
}

/** Light/dark switch; shown in the topbar and the login corner cluster. */
export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const next = theme === 'dark' ? 'light' : 'dark';
  const label = `Switch to ${next} mode`;
  return (
    <button
      type="button"
      className="btn btn-sm btn-icon btn-flyout"
      onClick={toggle}
      data-label={label}
      aria-label={label}
    >
      {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
    </button>
  );
}