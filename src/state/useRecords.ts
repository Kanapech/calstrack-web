import { useMemo } from 'react';
import { useStore } from './store';
import { decodeRows, type DecodedRecords } from '../lib/records';
import { collectKnownMeals, collectMealUsage } from '../lib/meals';
import type { Meal } from '../lib/protocol';

/** Typed, decoded view of the store's rows. Re-decodes only when rows change. */
export function useRecords(): DecodedRecords {
  const { rows } = useStore();
  return useMemo(() => decodeRows(rows), [rows]);
}

/** Every meal snapshot the user has logged or cooked — the food pool the
 * diary's picker, the recipe page and the command palette all search over,
 * sorted by how often the food is actually eaten (see collectKnownMeals).
 * One computation, every consumer. */
export function useKnownMeals(): Meal[] {
  const { intakes, recipes } = useRecords();
  return useMemo(
    () =>
      collectKnownMeals(
        [
          ...intakes.map((i) => i.meal),
          ...recipes.flatMap((r) => r.ingredients.map((ing) => ing.snapshotMeal)),
        ],
        collectMealUsage(intakes),
      ),
    [intakes, recipes],
  );
}