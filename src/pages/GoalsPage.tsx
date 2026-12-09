import { useState } from 'react';
import { useRecords } from '../state/useRecords';
import { GoalsEditor } from '../components/GoalsEditor';
import { MacroCamembert } from '../components/charts';
import { PencilIcon } from '../components/icons';
import { EmptyState } from '../components/ui';
import { fmtNum } from '../lib/format';
import type { WeightGoal } from '../lib/protocol';
import type { GoalsRecord } from '../lib/records';

const GOAL_LABELS: Record<WeightGoal, string> = {
  loseWeight: 'Lose weight',
  maintainWeight: 'Maintain weight',
  gainWeight: 'Gain weight',
};

const MEAL_LABELS: Record<string, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
  snack: 'Snack',
};

/** A stored macro fraction (0..1) as a whole percentage, or "—". */
function pct(f: number | null): string {
  return f == null ? '—' : `${fmtNum(f * 100, 0)}%`;
}

/** A signed number with its unit, or "—" when unset. */
function signed(n: number | null, unit: string): string {
  if (n == null) return '—';
  const sign = n > 0 ? '+' : n < 0 ? '−' : '';
  return `${sign}${fmtNum(Math.abs(n))} ${unit}`;
}

/** One label/value pair inside a card's totals grid; `primary` gives the
 *  card's headline value the accent treatment. */
function Item({
  label,
  value,
  primary = false,
}: {
  label: string;
  value: string;
  primary?: boolean;
}) {
  return (
    <div className={`total-item${primary ? ' is-primary' : ''}`}>
      <div className="label">{label}</div>
      <div className="value">{value}</div>
    </div>
  );
}

/**
 * The profile's goals — the one `goals:<profileId>` record the phone syncs.
 * Read-only summary plus an editor for the synced goal fields; the phone's
 * identity inputs (height, birthday, gender, PAL) never ride on the wire and
 * stay there — only their computed output, the daily kcal goal snapshot,
 * comes along for display. The record itself is created by the phone's
 * first sync, so before that the page says so instead of offering an edit.
 */
export function GoalsPage() {
  const { goals } = useRecords();
  const [editing, setEditing] = useState(false);

  const record: GoalsRecord | null = goals;

  // The split is all-three-or-none; the camembert needs all three.
  const macroSplit =
    record != null &&
    record.payload.carbGoalPct != null &&
    record.payload.proteinGoalPct != null &&
    record.payload.fatGoalPct != null
      ? {
          carbs: record.payload.carbGoalPct,
          protein: record.payload.proteinGoalPct,
          fat: record.payload.fatGoalPct,
        }
      : null;

  return (
    <>
      <div className="page-head">
        <h2>Goals</h2>
        {record ? (
          <button className="btn" onClick={() => setEditing(true)}>
            <PencilIcon width={15} height={15} /> Edit goals
          </button>
        ) : null}
      </div>

      {record ? (
        <>
          <div className="card">
            <h3>Daily kcal goal</h3>
            <div className="totals">
              <Item
                label="Current goal"
                primary
                value={
                  record.payload.kcalGoal == null
                    ? '—'
                    : `${fmtNum(record.payload.kcalGoal, 0)} kcal`
                }
              />
            </div>
            <p className="muted small" style={{ marginBottom: 0 }}>
              Snapshot from the phone, refreshed on every sync. The goal is
              computed there from profile inputs — height, age, gender,
              activity level — that stay on the device.
            </p>
          </div>

          <div className="card">
            <h3>Weight goal</h3>
            <div className="totals">
              <Item label="Goal" value={GOAL_LABELS[record.payload.weightGoal]} />
              <Item
                label="Weekly change"
                value={signed(record.payload.weeklyWeightGoalKg, 'kg/week')}
              />
              <Item
                label="Target weight"
                value={
                  record.payload.targetWeightKg == null
                    ? '—'
                    : `${fmtNum(record.payload.targetWeightKg)} kg`
                }
              />
              <Item
                label="Calorie taper"
                value={record.payload.caloriesTaperEnabled ? 'On' : 'Off'}
              />
            </div>
          </div>

          <div className="card">
            <h3>Calorie &amp; macro goals</h3>
            {/* The goal fields on the left, the camembert on the right —
                the chart column wraps under the fields on narrow screens. */}
            <div className="goal-split">
              <div className="goal-fields">
                <div className="totals">
                  <Item
                    label="Kcal adjustment"
                    value={signed(record.payload.kcalAdjustment, 'kcal')}
                  />
                </div>
                <div className="totals">
                  <Item
                    label="Meal shares"
                    value={
                      record.payload.mealKcalSharesPct == null
                        ? '—'
                        : Object.entries(record.payload.mealKcalSharesPct)
                            .map(
                              ([key, v]) =>
                                `${MEAL_LABELS[key] ?? key} ${fmtNum(v, 0)}%`,
                            )
                            .join(' · ') || '—'
                    }
                  />
                </div>
              </div>
              {macroSplit == null ? (
                <Item label="Macro split" value="—" />
              ) : (
                // The split as a camembert, in the app's macro colors,
                // with the numbers as pills to its right.
                <div className="macro-split">
                  <MacroCamembert {...macroSplit} />
                  <div className="macro-chips">
                    {(
                      [
                        ['carbs', macroSplit.carbs],
                        ['protein', macroSplit.protein],
                        ['fat', macroSplit.fat],
                      ] as const
                    ).map(([key, value]) => (
                      <span className="macro-chip" key={key}>
                        <span
                          className={`macro-dot ${key}`}
                          aria-hidden="true"
                        />
                        <span>
                          <b>{pct(value)}</b> {key}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="card">
            <h3>Water</h3>
            <div className="totals">
              <Item
                label="Daily goal"
                value={
                  record.payload.dailyWaterGoalMl == null
                    ? '—'
                    : `${fmtNum(record.payload.dailyWaterGoalMl, 0)} ml`
                }
              />
            </div>
          </div>
        </>
      ) : (
        <div className="card">
          <h3>Goals</h3>
          <EmptyState>
            No goals record yet. The phone creates it on its first sync — run
            <strong> Sync now</strong> under Settings → Data → Cloud sync once,
            then refresh here.
          </EmptyState>
        </div>
      )}

      {record && editing ? (
        <GoalsEditor record={record} onClose={() => setEditing(false)} />
      ) : null}
    </>
  );
}