import type { ActivityPayload, IntakePayload } from './protocol';

export interface NutrientTotals {
  kcal: number;
  carbs: number;
  fat: number;
  protein: number;
}

export const ZERO_TOTALS: NutrientTotals = {
  kcal: 0,
  carbs: 0,
  fat: 0,
  protein: 0,
};

/**
 * The Atwater densities — kcal per gram of each macro, the phone's
 * MacroCalc. The one place the 4/4/9 lives: the diary's macro gram goals,
 * the trends' energy-share bars and the nutrition modal's split bar all
 * convert grams to energy through it.
 */
export const KCAL_PER_G = { carbs: 4, fat: 9, protein: 4 } as const;

/**
 * One intake's contribution, mirroring the app's IntakeEntity getters:
 * `amount * (per100 ?? 0) / 100`. The stored amount is already in base
 * units, so no unit conversion happens here.
 */
export function intakeTotals(intake: IntakePayload): NutrientTotals {
  const n = intake.meal.nutriments;
  const scale = intake.amount / 100;
  return {
    kcal: (n.energyKcal100 ?? 0) * scale,
    carbs: (n.carbohydrates100 ?? 0) * scale,
    fat: (n.fat100 ?? 0) * scale,
    protein: (n.proteins100 ?? 0) * scale,
  };
}

export function sumTotals(list: NutrientTotals[]): NutrientTotals {
  return list.reduce<NutrientTotals>(
    (acc, t) => ({
      kcal: acc.kcal + t.kcal,
      carbs: acc.carbs + t.carbs,
      fat: acc.fat + t.fat,
      protein: acc.protein + t.protein,
    }),
    ZERO_TOTALS,
  );
}

/**
 * What one activity takes off the day's budget. burnedKcal is what the
 * app's aggregation sums; userKcal is the source of truth for Custom
 * activities and already mirrored there.
 */
export function activityBurned(activity: ActivityPayload): number {
  return activity.burnedKcal ?? activity.userKcal ?? 0;
}