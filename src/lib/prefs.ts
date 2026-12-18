// Picker behaviour preferences, stored the way the theme is (lib/theme.ts):
// one localStorage key, silent when storage is unavailable (private mode).

import { useState } from 'react';

const PREFILL_KEY = 'calstrack.prefillLastAmount';
const COUNT_BURNED_KEY = 'calstrack.countBurned';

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

/** Off unless explicitly turned on — the phone's gauge counts burned energy
 * by default, but this switch starts off so the ring reads gross intake
 * until the user opts into the netting. */
function storedCountBurned(): boolean {
  try {
    return localStorage.getItem(COUNT_BURNED_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Whether the day's kcal-left (and the goal ring's arc) subtracts burned
 * energy. Off by default: the ring reads gross intake against the goal and
 * the burned total stays a separate line. Turned on, net = eaten − burned.
 */
export function useCountBurned(): [boolean, (next: boolean) => void] {
  const [countBurned, setCountBurnedState] = useState(storedCountBurned);
  const setCountBurned = (next: boolean) => {
    setCountBurnedState(next);
    try {
      localStorage.setItem(COUNT_BURNED_KEY, next ? '1' : '0');
    } catch {
      // Storage can be unavailable (private mode); the toggle still works.
    }
  };
  return [countBurned, setCountBurned];
}