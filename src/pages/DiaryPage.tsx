import { useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { useRecords } from '../state/useRecords';
import { IntakeEditor } from '../components/IntakeEditor';
import { Banner } from '../components/ui';
import { collectKnownMeals } from '../lib/meals';
import { dayLabel, fmtKcal, fmtNum } from '../lib/format';
import { activityBurned, intakeTotals, sumTotals } from '../lib/totals';
import {
  INTAKE_TYPES,
  localDayKey,
  mealName,
  payloadDay,
  type IntakePayload,
  type IntakeType,
} from '../lib/protocol';

interface EditorState {
  type: IntakeType;
  existing: IntakePayload | null;
}

function shiftDay(day: string, delta: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return localDayKey(dt);
}

function sectionLabel(type: IntakeType): string {
  return type.charAt(0).toUpperCase() + type.slice(1);
}

export function DiaryPage() {
  const { remove } = useStore();
  const { intakes, activities, recipes } = useRecords();
  const [day, setDay] = useState(() => localDayKey(new Date()));
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const today = localDayKey(new Date());

  // The web app has no food database of its own; the picker offers every
  // meal snapshot the user has logged or cooked, from intakes and recipes.
  const knownMeals = useMemo(
    () =>
      collectKnownMeals([
        ...intakes.map((i) => i.meal),
        ...recipes.flatMap((r) => r.ingredients.map((ing) => ing.snapshotMeal)),
      ]),
    [intakes, recipes],
  );

  const dayIntakes = useMemo(
    () => intakes.filter((i) => payloadDay(i.dateTime) === day),
    [intakes, day],
  );

  const burned = useMemo(
    () =>
      activities
        .filter((a) => payloadDay(a.date) === day)
        .reduce((sum, a) => sum + activityBurned(a), 0),
    [activities, day],
  );

  const totals = useMemo(
    () => sumTotals(dayIntakes.map(intakeTotals)),
    [dayIntakes],
  );

  const byType = useMemo(() => {
    const map: Record<IntakeType, IntakePayload[]> = {
      breakfast: [],
      lunch: [],
      dinner: [],
      snack: [],
    };
    for (const i of dayIntakes) map[i.type].push(i);
    for (const t of INTAKE_TYPES) {
      map[t].sort((a, b) => a.dateTime.localeCompare(b.dateTime));
    }
    return map;
  }, [dayIntakes]);

  async function onDelete(intake: IntakePayload) {
    if (
      !window.confirm(
        `Delete "${mealName(intake.meal)}"? The phone removes it on its next sync.`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      await remove('intake', intake.id, intake);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      {error ? <Banner kind="error">{error}</Banner> : null}

      <div className="page-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            className="btn btn-sm"
            onClick={() => setDay(shiftDay(day, -1))}
            title="Previous day"
          >
            ‹
          </button>
          <h2 style={{ minWidth: 190, textAlign: 'center' }}>
            {dayLabel(day)}
          </h2>
          <button
            className="btn btn-sm"
            onClick={() => setDay(shiftDay(day, 1))}
            title="Next day"
          >
            ›
          </button>
          {day !== today ? (
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => setDay(today)}
            >
              Today
            </button>
          ) : null}
        </div>
        <input
          type="date"
          value={day}
          onChange={(e) => {
            if (e.target.value) setDay(e.target.value);
          }}
          style={{ width: 'auto' }}
        />
      </div>

      <div className="totals">
        <div className="total-item is-primary">
          <div className="label">Energy</div>
          <div className="value">
            {fmtKcal(totals.kcal)} <small>kcal</small>
          </div>
        </div>
        <div className="total-item">
          <div className="label">Carbs</div>
          <div className="value">
            {fmtNum(totals.carbs)} <small>g</small>
          </div>
        </div>
        <div className="total-item">
          <div className="label">Fat</div>
          <div className="value">
            {fmtNum(totals.fat)} <small>g</small>
          </div>
        </div>
        <div className="total-item">
          <div className="label">Protein</div>
          <div className="value">
            {fmtNum(totals.protein)} <small>g</small>
          </div>
        </div>
        <div className="total-item">
          <div className="label">Burned</div>
          <div className="value">
            −{fmtKcal(burned)} <small>kcal</small>
          </div>
        </div>
      </div>

      {INTAKE_TYPES.map((type) => (
        <section key={type}>
          <div className="section-title">
            <span>{sectionLabel(type)}</span>
            <button
              className="btn btn-sm"
              onClick={() => setEditor({ type, existing: null })}
            >
              + Add
            </button>
          </div>
          <div className="card">
            {byType[type].length === 0 ? (
              <div className="empty small">Nothing logged for this meal.</div>
            ) : (
              byType[type].map((i) => {
                const t = intakeTotals(i);
                // The app labels intakes with the meal's own unit, not the
                // stored unit string — mirror that.
                const unitLabel = i.meal.mealUnit ?? 'g/ml';
                return (
                  <div className="row-item" key={i.id}>
                    {i.meal.thumbnailImageUrl ? (
                      <img
                        className="thumb"
                        src={i.meal.thumbnailImageUrl}
                        alt=""
                        loading="lazy"
                      />
                    ) : (
                      <div className="thumb" />
                    )}
                    <div className="row-main">
                      <div className="row-title">{mealName(i.meal)}</div>
                      <div className="row-sub">
                        {fmtNum(i.amount)} {unitLabel} · {fmtNum(t.carbs)} g
                        carbs · {fmtNum(t.fat)} g fat · {fmtNum(t.protein)} g
                        protein
                      </div>
                    </div>
                    <div className="row-value">
                      {fmtKcal(t.kcal)} <span className="unit">kcal</span>
                    </div>
                    <div className="row-actions">
                      <button
                        className="btn btn-sm btn-ghost"
                        onClick={() =>
                          setEditor({ type: i.type, existing: i })
                        }
                      >
                        Edit
                      </button>
                      <button
                        className="btn btn-sm btn-ghost"
                        onClick={() => void onDelete(i)}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      ))}

      {editor ? (
        <IntakeEditor
          initial={editor.existing}
          initialType={editor.type}
          knownMeals={knownMeals}
          onClose={() => setEditor(null)}
        />
      ) : null}
    </>
  );
}