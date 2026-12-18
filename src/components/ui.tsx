import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ComponentPropsWithRef,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useTheme } from '../lib/theme';
import { CloseIcon, MoonIcon, SunIcon } from './icons';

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
  onSubmit,
  submitHint,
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
  /** The dialog's primary action, fired on Enter — the editors' "type the
   * amount, press Enter" flow. Only the topmost dialog reacts, the same
   * rule Escape follows. Omit it (or pass undefined while busy) to leave
   * the keyboard to the content. */
  onSubmit?: () => void;
  /** Muted hint line under the content — "↵ save · esc close". Rendered
   * only while `onSubmit` is set. */
  submitHint?: string;
  children: ReactNode;
  /** Extra class on the dialog box itself — the editors use it to open the
   * dialog up into the two-pane split on wide screens. */
  className?: string;
}) {
  const [id] = useState(() => nextModalId++);
  const onCloseRef = useRef(onClose);
  const onSubmitRef = useRef(onSubmit);
  useEffect(() => {
    onCloseRef.current = onClose;
    onSubmitRef.current = onSubmit;
  });

  useEffect(() => {
    modalStack.push(id);
    const onKey = (e: KeyboardEvent) => {
      // Escape closes only the topmost dialog: modals can stack (e.g. a
      // confirm dialog over an editor), and every mounted Modal would
      // otherwise react to the same keypress. Enter follows the same rule.
      if (modalStack[modalStack.length - 1] !== id) return;
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      const submit = onSubmitRef.current;
      if (e.key !== 'Enter' || !submit) return;
      if (e.isComposing) return;
      if (e.ctrlKey || e.metaKey) {
        // The save chord: Enter plus Ctrl/⌘ runs the dialog's primary
        // action from anywhere in it — the escape hatch for when focus
        // sits on a control that owns plain Enter (a button, the search
        // box, a checkbox).
        e.preventDefault();
        submit();
        return;
      }
      // The global shortcuts' guards: no Alt chord. And native activation
      // wins wherever focus sits on a control that owns Enter itself — a
      // button, link, select, checkbox or radio — or on a field marked to
      // keep its Enter (the picker's search box, which picks the
      // highlighted result, or saves when that result is already picked).
      if (e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el) {
        const tag = el.tagName;
        if (
          tag === 'BUTTON' ||
          tag === 'A' ||
          tag === 'SELECT' ||
          el.isContentEditable ||
          el.hasAttribute('data-enter-ignore') ||
          (tag === 'INPUT' &&
            ((el as HTMLInputElement).type === 'checkbox' ||
              (el as HTMLInputElement).type === 'radio'))
        ) {
          return;
        }
      }
      e.preventDefault();
      submit();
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
        {submitHint && onSubmit ? (
          <div className="modal-hint">{submitHint}</div>
        ) : null}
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
 * A text field with a × that clears it. The wrapper positions the button
 * over the field's right edge and the field makes room for it while the ×
 * shows; every other input prop — type, placeholder, ref, onKeyDown — is
 * forwarded untouched, so it drops into a <Field> exactly where a plain
 * <input> sat. Clearing fires the field's own onChange with an empty value,
 * the same path typing uses.
 */
export function ClearableInput({
  value,
  onChange,
  ...rest
}: ComponentPropsWithRef<'input'>) {
  const clearable = Boolean(value) && !rest.disabled;
  return (
    <span className={`clearable${clearable ? ' has-x' : ''}`}>
      <input {...rest} value={value} onChange={onChange} />
      {clearable ? (
        <button
          type="button"
          className="clear-x"
          aria-label="Clear"
          onClick={() => {
            const t = { value: '' };
            onChange?.({
              target: t,
              currentTarget: t,
            } as ChangeEvent<HTMLInputElement>);
          }}
        >
          <CloseIcon width={12} height={12} />
        </button>
      ) : null}
    </span>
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