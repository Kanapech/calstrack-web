import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { CloseIcon, QuestionIcon, TickIcon } from './icons';

/** How long the armed "?" waits before it disarms back to the cross. */
const ARM_TIMEOUT_MS = 3000;
/** The beat the green tick holds before the removal actually runs, so the
 *  confirm reads as a success before the row leaves the screen. */
const GONE_BEAT_MS = 300;

type Phase = 'idle' | 'armed' | 'gone';

/**
 * The remove button with the two-step confirm folded in — no dialog. The
 * first click arms it: the cross morphs into a question mark ("sure?") in
 * a warn wash, and disarms on its own when the second click does not come.
 * The second click confirms: a green tick, and a beat later `onRemove`
 * runs and the row leaves the screen.
 *
 * Two shapes share the behaviour: the round icon cross of the rows
 * (`variant="icon"`, the picked-row pattern) and the editors' footer
 * `btn-danger` (`variant="text"`, whose label swaps Delete → Sure? → ✓).
 *
 * The tick deliberately outlives its button by the beat: the store drops
 * server-backed rows locally the moment `remove` is asked for, and the
 * picked lists splice instantly, so without it the confirm would flash
 * past unseen.
 */
export function DeleteButton({
  onRemove,
  label = 'Delete',
  variant = 'icon',
  disabled = false,
  style,
}: {
  /** Runs a beat after the confirm click — the row leaves the screen. */
  onRemove: () => void;
  /** The idle label; also the button's title and aria-label. */
  label?: string;
  variant?: 'icon' | 'text';
  disabled?: boolean;
  style?: CSSProperties;
}) {
  const [phase, setPhase] = useState<Phase>('idle');
  const armTimer = useRef<number | null>(null);

  // The disarm timer dies with the component. The removal beat is allowed
  // to land even after the row unmounted it — the write is already asked
  // for, and React no-ops the state set that follows.
  useEffect(
    () => () => {
      if (armTimer.current != null) window.clearTimeout(armTimer.current);
    },
    [],
  );

  function click() {
    if (disabled) return;
    if (phase === 'idle') {
      setPhase('armed');
      armTimer.current = window.setTimeout(
        () => setPhase('idle'),
        ARM_TIMEOUT_MS,
      );
      return;
    }
    if (phase !== 'armed') return;
    if (armTimer.current != null) window.clearTimeout(armTimer.current);
    setPhase('gone');
    window.setTimeout(() => {
      onRemove();
      // If the removal failed the row is back — hand the button its cross
      // again so the delete can be retried. On success the row (and this
      // button with it) is already gone, and the set is a no-op.
      setPhase('idle');
    }, GONE_BEAT_MS);
  }

  const icon =
    phase === 'idle' ? (
      <CloseIcon width={14} height={14} />
    ) : phase === 'armed' ? (
      <QuestionIcon width={14} height={14} />
    ) : (
      <TickIcon width={14} height={14} />
    );

  if (variant === 'text') {
    return (
      <button
        type="button"
        className={`btn btn-danger confirm-delete confirm-delete-text confirm-delete-${phase}`}
        onClick={click}
        disabled={disabled}
        title={label}
        aria-label={label}
        style={style}
      >
        {/* The key remounts the span on every phase change, replaying the
            swap animation — and the idle mount stays still. */}
        <span className="confirm-delete-icon" key={phase}>
          {phase === 'idle' ? label : phase === 'armed' ? 'Sure?' : icon}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      className={`picked-remove confirm-delete confirm-delete-${phase}`}
      onClick={click}
      title={label}
      aria-label={label}
      style={style}
    >
      <span className="confirm-delete-icon" key={phase}>
        {icon}
      </span>
    </button>
  );
}