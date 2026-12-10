import { fmtNum } from './format';
import type { Meal, MealNutriments } from './protocol';

export type MacroKey = 'carbs' | 'fat' | 'protein';

export interface MacroChip {
  macro: MacroKey;
  /** The chip's word ("carbs", "fat", "protein"). */
  label: string;
  /** The bolded value's text, already formatted ("12.3", "60%"). */
  value: string;
  /** Suffix between value and label ("g"); omit for none (percent chips). */
  unit?: string;
  /** False omits the chip: a value the food never reported reads as absent,
   *  never as a misleading 0 (the phone app's #1474 rule). */
  reported?: boolean;
}

/** Which of the trio a set of meals actually reports — the #1474 rule at
 *  section or day scale, so aggregated totals never show a misleading 0. */
export function reportedNutrients(meals: readonly Meal[]): {
  energy: boolean;
  carbs: boolean;
  fat: boolean;
  protein: boolean;
} {
  return {
    energy: meals.some((m) => m.nutriments.energyKcal100 != null),
    carbs: meals.some((m) => m.nutriments.carbohydrates100 != null),
    fat: meals.some((m) => m.nutriments.fat100 != null),
    protein: meals.some((m) => m.nutriments.proteins100 != null),
  };
}

/** The three macros as chips from pre-aggregated totals with the reported
 *  flags of the foods behind them (a meal section's or the day's chips). */
export function macroChipsFromTotals(
  totals: { carbs: number; fat: number; protein: number },
  reported: { carbs: boolean; fat: boolean; protein: boolean },
): MacroChip[] {
  return [
    {
      macro: 'carbs',
      label: 'carbs',
      value: fmtNum(totals.carbs),
      unit: 'g',
      reported: reported.carbs,
    },
    {
      macro: 'fat',
      label: 'fat',
      value: fmtNum(totals.fat),
      unit: 'g',
      reported: reported.fat,
    },
    {
      macro: 'protein',
      label: 'protein',
      value: fmtNum(totals.protein),
      unit: 'g',
      reported: reported.protein,
    },
  ];
}

/** The three macros as chips from one food's per-100 values, optionally
 *  scaled by an entered amount (the chips then show what that portion
 *  contains instead of the per-100 reference). */
export function macroChips(
  n: Pick<MealNutriments, 'carbohydrates100' | 'fat100' | 'proteins100'>,
  scale = 1,
): MacroChip[] {
  return macroChipsFromTotals(
    {
      carbs: (n.carbohydrates100 ?? 0) * scale,
      fat: (n.fat100 ?? 0) * scale,
      protein: (n.proteins100 ?? 0) * scale,
    },
    {
      carbs: n.carbohydrates100 != null,
      fat: n.fat100 != null,
      protein: n.proteins100 != null,
    },
  );
}