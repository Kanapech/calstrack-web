import { useEffect, useRef, type RefObject } from 'react';

/**
 * Dismiss an open popover on an outside pointerdown or Escape — the way the
 * date, time and select pickers do. Escape is consumed so a modal or dialog
 * underneath does not also close (its listener sits on window); `onFocusOut`
 * adds the select's rule that focus leaving the widget closes the list too.
 * `onClose` may be an inline closure — it is kept in a ref, so the listeners
 * are bound once per open, not re-bound on every render.
 */
export function useDismiss(
  open: boolean,
  rootRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  onFocusOut = false,
): void {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const dismiss = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) onCloseRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // The popover is the topmost layer: consume Escape so a modal or
      // dialog underneath does not also close (its listener sits on window).
      e.stopPropagation();
      onCloseRef.current();
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', onKey);
    let focusOut: ((e: FocusEvent) => void) | null = null;
    if (onFocusOut) {
      focusOut = (e: FocusEvent) => {
        if (!rootRef.current?.contains(e.relatedTarget as Node)) {
          onCloseRef.current();
        }
      };
      document.addEventListener('focusout', focusOut);
    }
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', onKey);
      if (focusOut) document.removeEventListener('focusout', focusOut);
    };
  }, [open, rootRef, onFocusOut]);
}
