import { useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { useRecords } from '../state/useRecords';
import { IntakeEditor } from '../components/IntakeEditor';
import { CopyMealsModal } from '../components/CopyMealsModal';
import { NutritionModal } from '../components/NutritionModal';
import { DatePicker } from '../components/DatePicker';
import { useConfirm } from '../components/ConfirmDialog';
import { ChevronDownIcon, CloseIcon, CopyIcon, InfoIcon, PencilIcon } from '../components/icons';
import { Banner } from '../components/ui';
import { collectKnownMeals } from '../lib/meals';
import { dayLabel, fmtKcal, fmtNum, shiftDayKey } from '../lib/format';
import { activityBurned, intakeTotals, sumTotals } from '../lib/totals';
import {
  computeRecipeNutrition,
  type RecipeMathResult,
} from '../lib/recipeMath';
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
  /** The meal's current intakes when adding — the editor prefills them, so
   * the round pencil opens a meal editor that shows what's already logged
   * instead of a blank add form. */
  mealIntakes?: IntakePayload[];
}

function sectionLabel(type: IntakeType): string {
  return type.charAt(0).toUpperCase() + type.slice(1);
}

export function DiaryPage() {
  const { remove, push } = useStore();
  const { intakes, activities, recipes } = useRecords();
  const [day, setDay] = useState(() => localDayKey(new Date()));
  const [editor, setEditor] = useState<EditorState | null>(null);
  // The diary entries the copy modal is working on — a whole meal section.
  // Copies land as fresh intakes on another meal or day.
  const [copy, setCopy] = useState<IntakePayload[] | null>(null);
  // Drag & drop moves: the entry's id while it flies between meals, and the
  // meal section currently hovered as the drop target.
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<IntakeType | null>(null);
  const [nutrition, setNutrition] = useState<IntakePayload | null>(null);
  // Which scope's full nutrition facts are open: one meal's section, or the
  // whole day. The per-row modal above stays single-food.
  const [facts, setFacts] = useState<IntakeType | 'day' | null>(null);
  // Which meal sections are unfolded. Folding one hides its rows but keeps
  // the heading's running totals and actions in view — the editors'
  // foldable-zone pattern at diary scale. All start open.
  const [mealOpen, setMealOpen] = useState<Record<IntakeType, boolean>>({
    breakfast: true,
    lunch: true,
    dinner: true,
    snack: true,
  });
  const [error, setError] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();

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

  // Which nutrients the day's foods actually report — the rows' reported-only
  // rule at day scale, so the totals block never shows a misleading 0 (the
  // phone app's #1474 rule). Burned energy is activities, not foods, and
  // stays a plain number.
  const dayReported = useMemo(
    () => ({
      energy: dayIntakes.some((i) => i.meal.nutriments.energyKcal100 != null),
      carbs: dayIntakes.some((i) => i.meal.nutriments.carbohydrates100 != null),
      fat: dayIntakes.some((i) => i.meal.nutriments.fat100 != null),
      protein: dayIntakes.some((i) => i.meal.nutriments.proteins100 != null),
    }),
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

  // Each meal section's headline: its kcal and the macros its foods actually
  // report — the rows' reported-only rule applied at section scale, so a
  // value no food reported never shows up as a real 0 (the phone app's
  // #1474 rule).
  const mealStats = useMemo(() => {
    const out = {} as Record<
      IntakeType,
      {
        kcal: number;
        energyReported: boolean;
        chips: { macro: string; label: string; value: number }[];
      }
    >;
    for (const t of INTAKE_TYPES) {
      const list = byType[t];
      const totals = sumTotals(list.map(intakeTotals));
      const chips = [
        {
          macro: 'carbs',
          label: 'carbs',
          value: totals.carbs,
          reported: list.some((i) => i.meal.nutriments.carbohydrates100 != null),
        },
        {
          macro: 'fat',
          label: 'fat',
          value: totals.fat,
          reported: list.some((i) => i.meal.nutriments.fat100 != null),
        },
        {
          macro: 'protein',
          label: 'protein',
          value: totals.protein,
          reported: list.some((i) => i.meal.nutriments.proteins100 != null),
        },
      ].filter((c) => c.reported);
      out[t] = {
        kcal: totals.kcal,
        energyReported: list.some((i) => i.meal.nutriments.energyKcal100 != null),
        chips,
      };
    }
    return out;
  }, [byType]);

  // The full-nutrient picture of each meal and of the whole day, aggregated
  // the way a recipe's is: every food's per-100 values scaled by its amount.
  // A nutrient stays null when no food reported it, so the modal never shows
  // a misleading 0 — the same math intakeTotals uses.
  const nutritionByScope = useMemo(() => {
    const aggregate = (list: IntakePayload[]): RecipeMathResult =>
      computeRecipeNutrition(
        list.map((i) => ({
          nutriments: i.meal.nutriments,
          convertedAmountG: i.amount,
        })),
      );
    const out = {} as Record<IntakeType | 'day', RecipeMathResult>;
    out.day = aggregate(dayIntakes);
    for (const t of INTAKE_TYPES) out[t] = aggregate(byType[t]);
    return out;
  }, [dayIntakes, byType]);

  async function onDelete(intake: IntakePayload) {
    const ok = await confirm(
      `Delete "${mealName(intake.meal)}"?`,
      'The phone removes it on its next sync.',
    );
    if (!ok) return;
    setError(null);
    try {
      await remove('intake', intake.id, intake);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  /** Move an entry onto another meal of the day. Same record id, new meal
   * type — an in-place update the phone syncs like any edit, never a
   * duplicate. The entry keeps its logged time; only its meal slot changes. */
  async function onMove(intake: IntakePayload, type: IntakeType) {
    if (intake.type === type) return;
    setError(null);
    try {
      await push('intake', intake.id, { ...intake, type });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  // The open facts scope's numbers, ready for the modal: its aggregated
  // per-100 values and how many foods it covers.
  const factsNutrition = facts == null ? null : nutritionByScope[facts];
  const factsCount =
    facts == null
      ? 0
      : facts === 'day'
        ? dayIntakes.length
        : byType[facts].length;

  return (
    <>
      {confirmDialog}
      {error ? <Banner kind="error">{error}</Banner> : null}

      <div className="page-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            className="btn btn-sm"
            onClick={() => setDay(shiftDayKey(day, -1))}
            title="Previous day"
          >
            ‹
          </button>
          <h2 style={{ minWidth: 190, textAlign: 'center' }}>
            {dayLabel(day)}
          </h2>
          <button
            className="btn btn-sm"
            onClick={() => setDay(shiftDayKey(day, 1))}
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
        <DatePicker value={day} onChange={setDay} />
      </div>

      {/* The day's own heading row: the totals below are the headline, and
          the ⓘ opens the whole day's full nutrient table. */}
      <div className="section-title">
        <span>Day summary</span>
        <button
          type="button"
          className="btn btn-sm btn-icon"
          onClick={() => setFacts('day')}
          title="Full nutrition facts for the day"
          aria-label="Nutrition facts for the whole day"
          disabled={dayIntakes.length === 0}
        >
          <InfoIcon width={15} height={15} />
        </button>
      </div>

      <div className="totals">
        <div className="total-item is-primary">
          <div className="label">Energy</div>
          <div className="value">
            {dayReported.energy ? fmtKcal(totals.kcal) : '—'}{' '}
            <small>kcal</small>
          </div>
        </div>
        <div className="total-item">
          <div className="label">Carbs</div>
          <div className="value">
            {dayReported.carbs ? fmtNum(totals.carbs) : '—'} <small>g</small>
          </div>
        </div>
        <div className="total-item">
          <div className="label">Fat</div>
          <div className="value">
            {dayReported.fat ? fmtNum(totals.fat) : '—'} <small>g</small>
          </div>
        </div>
        <div className="total-item">
          <div className="label">Protein</div>
          <div className="value">
            {dayReported.protein ? fmtNum(totals.protein) : '—'} <small>g</small>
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
        <section
          key={type}
          className={`diary-meal${dropTarget === type ? ' is-drop-target' : ''}`}
          // The whole section accepts drops — heading included — so an entry
          // can land on a folded meal too; the drop unfolds it. Foreign
          // drags (text from elsewhere) are ignored: only our own dragged
          // row sets the dragging state.
          onDragOver={(e) => {
            if (dragging == null) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            setDropTarget(type);
          }}
          onDragLeave={(e) => {
            // Dragging across the section's own rows fires dragleave too —
            // only clear when the pointer truly left the section.
            if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
            setDropTarget((t) => (t === type ? null : t));
          }}
          onDrop={(e) => {
            e.preventDefault();
            const id = e.dataTransfer.getData('text/plain');
            setDragging(null);
            setDropTarget(null);
            const intake = dayIntakes.find((x) => x.id === id);
            if (intake == null) return;
            // Unfold the target meal so the moved row stays in view.
            setMealOpen((o) => ({ ...o, [type]: true }));
            void onMove(intake, type);
          }}
        >
          <div className="section-title">
            {/* The meal's name folds its rows away under this toggle — the
                editors' disclosure pattern at diary scale. The heading's
                right side (running totals, ⓘ, pencil) stays put as siblings,
                so the fold never hides the meal's numbers or its actions.
                Every section folds, empty ones too: their "nothing logged"
                card hides the same way, keeping a long day short. */}
            <button
              type="button"
              className="row-expand meal-toggle"
              aria-expanded={mealOpen[type]}
              onClick={() =>
                setMealOpen((o) => ({ ...o, [type]: !o[type] }))
              }
            >
              <ChevronDownIcon width={14} height={14} />
              <span className="row-name">{sectionLabel(type)}</span>
            </button>
            <div className="section-title-side">
              {byType[type].length > 0 ? (
                <>
                  {/* The meal's running total: its kcal and the macros its
                      foods report — the rows' chips at section scale. */}
                  <span className="meal-summary">
                    <span>
                      {/* "—" when no food in the meal reported energy, never
                          a misleading 0 — the phone app's #1474 rule. */}
                      {mealStats[type].energyReported ? (
                        <>
                          <b>{fmtKcal(mealStats[type].kcal)}</b> kcal
                        </>
                      ) : (
                        <b>—</b>
                      )}
                    </span>
                    {mealStats[type].chips.length > 0 ? (
                      <span className="macro-chips">
                        {mealStats[type].chips.map((c) => (
                          <span className="macro-chip" key={c.macro}>
                            <span
                              className={`macro-dot ${c.macro}`}
                              aria-hidden="true"
                            />
                            <span>
                              <b>{fmtNum(c.value)}</b> g {c.label}
                            </span>
                          </span>
                        ))}
                      </span>
                    ) : null}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm btn-icon"
                    onClick={() => setFacts(type)}
                    title="Full nutrition facts for this meal"
                    aria-label={`Nutrition facts for ${sectionLabel(type)}`}
                  >
                    <InfoIcon width={15} height={15} />
                  </button>
                  {/* Copy the whole meal onto another meal or day: every
                      entry becomes a fresh intake, so the copies keep their
                      food-level detail and sync to the phone like any log. */}
                  <button
                    type="button"
                    className="btn btn-sm btn-icon"
                    onClick={() => setCopy(byType[type])}
                    title={`Copy this ${sectionLabel(type).toLowerCase()} to another meal or day`}
                    aria-label={`Copy ${sectionLabel(type)} to another meal or day`}
                  >
                    <CopyIcon width={15} height={15} />
                  </button>
                </>
              ) : null}
              {/* The round, palette-colored pencil — the meal's edit action. It
                  opens the meal editor prefilled with this meal's current
                  intakes, and unfolds the section so the rows stay in view. */}
              <button
                type="button"
                className="btn btn-add-round"
                onClick={() => {
                  setMealOpen((o) => ({ ...o, [type]: true }));
                  setEditor({
                    type,
                    existing: null,
                    mealIntakes: byType[type],
                  });
                }}
                title={`Edit ${sectionLabel(type)}`}
                aria-label={`Edit ${sectionLabel(type)}`}
              >
                <PencilIcon width={15} height={15} />
              </button>
            </div>
          </div>
          {mealOpen[type] ? (
            <div className="card">
              {byType[type].length === 0 ? (
                <div className="empty small">Nothing logged for this meal.</div>
              ) : (
                byType[type].map((i) => {
                  const t = intakeTotals(i);
                  // The app labels intakes with the meal's own unit, not the
                  // stored unit string — mirror that.
                  const unitLabel = i.meal.mealUnit ?? 'g/ml';
                  // Only macros the food actually reports become chips, so a
                  // missing value never shows up as a real 0 (the phone
                  // app's #1474 rule).
                  const n = i.meal.nutriments;
                  const chips = [
                    {
                      macro: 'carbs',
                      label: 'carbs',
                      value: t.carbs,
                      reported: n.carbohydrates100 != null,
                    },
                    {
                      macro: 'fat',
                      label: 'fat',
                      value: t.fat,
                      reported: n.fat100 != null,
                    },
                    {
                      macro: 'protein',
                      label: 'protein',
                      value: t.protein,
                      reported: n.proteins100 != null,
                    },
                  ].filter((c) => c.reported);
                  return (
                    <div
                      className={`row-item diary-row${dragging === i.id ? ' is-dragging' : ''}`}
                      key={i.id}
                      // The row is grabbable: drag it onto another meal's
                      // section to move it there. The id rides in the drag
                      // payload; the drop looks it up in the day's entries.
                      draggable
                      title="Drag to another meal to move it"
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', i.id);
                        e.dataTransfer.effectAllowed = 'move';
                        setDragging(i.id);
                      }}
                      onDragEnd={() => {
                        setDragging(null);
                        setDropTarget(null);
                      }}
                    >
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
                          {fmtNum(i.amount)} {unitLabel}
                        </div>
                        {chips.length > 0 ? (
                          <div className="macro-chips">
                            {chips.map((c) => (
                              <span className="macro-chip" key={c.macro}>
                                <span
                                  className={`macro-dot ${c.macro}`}
                                  aria-hidden="true"
                                />
                                <span>
                                  <b>{fmtNum(c.value)}</b> g {c.label}
                                </span>
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>
                      <div className="row-value">
                        {fmtKcal(t.kcal)} <span className="unit">kcal</span>
                      </div>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn-sm btn-icon"
                          onClick={() => setNutrition(i)}
                          title="Full nutrition facts"
                          aria-label={`Nutrition facts for ${mealName(i.meal)}`}
                        >
                          <InfoIcon width={15} height={15} />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-icon"
                          onClick={() =>
                            setEditor({ type: i.type, existing: i })
                          }
                          title="Edit"
                          aria-label={`Edit ${mealName(i.meal)}`}
                        >
                          <PencilIcon width={15} height={15} />
                        </button>
                        {/* The round cross delete — the editors' picked-row
                            pattern: red at rest so it reads as the
                            destructive action, danger-soft on hover. */}
                        <button
                          type="button"
                          className="picked-remove"
                          onClick={() => void onDelete(i)}
                          title="Delete"
                          aria-label={`Delete ${mealName(i.meal)}`}
                        >
                          <CloseIcon width={14} height={14} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : null}
        </section>
      ))}

      {editor ? (
        <IntakeEditor
          initial={editor.existing}
          initialType={editor.type}
          knownMeals={knownMeals}
          existingIntakes={editor.mealIntakes}
          initialDate={day}
          onClose={() => setEditor(null)}
        />
      ) : null}

      {copy ? (
        <CopyMealsModal intakes={copy} onClose={() => setCopy(null)} />
      ) : null}

      {nutrition ? (
        <NutritionModal
          title={mealName(nutrition.meal)}
          meal={nutrition.meal}
          nutriments={nutrition.meal.nutriments}
          columns={[
            { label: 'Per 100 g/ml', scale: 1 },
            {
              label: `${fmtNum(nutrition.amount)} ${nutrition.meal.mealUnit ?? 'g/ml'}`,
              // The stored amount is in base units, so every per-100 value
              // scales by amount / 100 — the same math intakeTotals uses.
              scale: nutrition.amount / 100,
              hero: true,
            },
          ]}
          onClose={() => setNutrition(null)}
        />
      ) : null}

      {/* The meal's or the day's full nutrient table: the same modal the
          recipes use, with the per-100 reference beside the scope's total —
          the aggregation treats the whole meal (or day) as one combined
          food. No `meal` prop, so it keeps the plain heading. */}
      {facts && factsNutrition ? (
        <NutritionModal
          title={
            facts === 'day' ? 'Day summary' : `${sectionLabel(facts)} total`
          }
          description={`${factsCount} food${factsCount === 1 ? '' : 's'} · ${fmtNum(factsNutrition.totalWeightG)} g`}
          nutriments={factsNutrition.per100}
          columns={[
            { label: 'Per 100 g/ml', scale: 1 },
            {
              // What the whole meal (or day) adds up to: the aggregated
              // per-100 values spread over the combined weight.
              label: facts === 'day' ? 'Day total' : 'Meal total',
              scale: factsNutrition.totalWeightG / 100,
              hero: true,
            },
          ]}
          onClose={() => setFacts(null)}
        />
      ) : null}
    </>
  );
}