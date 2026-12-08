import { useEffect, useState } from 'react';

/**
 * True while the viewport is at least `px` wide. The editors use it to
 * decide between their two-pane split (wide) and the stacked foldable
 * zones (narrow); it tracks the media query live so a resize re-flows
 * the dialog without a reload.
 */
export function useIsWide(px = 960): boolean {
  const [wide, setWide] = useState(
    () => window.matchMedia(`(min-width: ${px}px)`).matches,
  );
  useEffect(() => {
    const mq = window.matchMedia(`(min-width: ${px}px)`);
    const onChange = (e: MediaQueryListEvent) => setWide(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [px]);
  return wide;
}