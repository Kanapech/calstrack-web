// Picker behaviour preferences, stored the way the theme is (lib/theme.ts):
// one localStorage key, silent when storage is unavailable (private mode).

import { useState } from 'react';

const PREFILL_KEY = 'calstrack.prefillLastAmount';

/** On unless explicitly turned off — the toggle is the escape hatch back to
 * the plain 100-unit seed, not a feature waiting to be discovered. */
function storedPrefill(): boolean {
  try {
    return localStorage.getItem(PREFILL_KEY) !== '0';
  } catch {
    return true;
  }
}

/**
 * Whether a food tapped in the picker joins the picked set at the amount and
 * unit it was last logged with, when it has been logged before. Foods with no
 * history keep the plain 100-unit seed either way.
 */
export function usePrefillLastAmount(): [boolean, (next: boolean) => void] {
  const [prefill, setPrefillState] = useState(storedPrefill);
  const setPrefill = (next: boolean) => {
    setPrefillState(next);
    try {
      localStorage.setItem(PREFILL_KEY, next ? '1' : '0');
    } catch {
      // Storage can be unavailable (private mode); the toggle still works.
    }
  };
  return [prefill, setPrefill];
}