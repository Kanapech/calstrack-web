import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { useStore } from '../state/store';
import { useKnownMeals, useRecords } from '../state/useRecords';
import { KcalGoalRing, MacroRing } from '../components/charts';
import { IntakeEditor } from '../components/IntakeEditor';
import { CopyMealsModal } from '../components/CopyMealsModal';
import { MealThumb } from '../components/MealPicker';
import { NutritionModal, PER_100_FOOD } from '../components/NutritionModal';
import { DatePicker } from '../components/DatePicker';
import { DeleteButton } from '../components/DeleteButton';
import { WeekStrip, type WeekDayStat } from '../components/WeekStrip';
import {
  CalendarIcon,
  ChevronDownIcon,
  CopyIcon,
  InfoIcon,
  MealTypeIcon,
  PencilIcon,
} from '../components/icons';
import { Banner, TotalItem } from '../components/ui';
import { MacroChips } from '../components/MacroChips';
import {
  macroChips,
  macroChipsFromTotals,
  reportedNutrients,
  type MacroChip,
} from '../lib/macroChips';
import {
  dayLabel,
  fmtKcal,
  fmtNum,
  shiftDayKey,
} from '../lib/format';
import { messageOf } from '../lib/errors';
import { useCountBurned } from '../lib/prefs';
import { useSaveAction } from '../lib/useSaveAction';
import {
  activityBurned,
  intakeTotals,
  sumTotals,
  KCAL_PER_G,
} from '../lib/totals';
import {
  computeRecipeNutrition,
  type RecipeMathResult,
} from '../lib/recipeMath';
import {
  INTAKE_LABELS,
  INTAKE_TYPES,
  localDayKey,
  mealName,
  payloadDay,
  toLocalIso,
  type IntakePayload,
  type IntakeType,
  type Meal,
} from '../lib/protocol';

interface EditorState {
  type: IntakeType;
  existing: IntakePayload | null;
  /** The meal's current intakes when adding — the editor prefills them, so
   * the round pencil opens a meal editor that shows what's already logged
   * instead of a blank add form. */
  mealIntakes?: IntakePayload[];
  /** A food the command palette asked for: it opens as the set's first
   * pick, the amount still the user's to set. */
  pick?: Meal | null;
}

/**
 * The timestamp for an entry re-timed into the slot between two neighbours:
 * their midpoint at full millisecond precision, or null when the neighbours
 * are too close for a slot to fit between them. Entries of a copied meal all
 * share one timestamp, and no timestamp exists between equal ones — the
 * caller then re-times the whole meal one second apart in the new order, so
 * the landing slot means exactly what it showed. The diary's order comes
 * from dateTime alone — the payload carries no separate sort field — so a
 * reorder is a timestamp between the neighbours, and the phone reads the
 * same order back.
 */
function slotBetween(prevMs: number, nextMs: number): number | null {
  const mid = Math.floor((prevMs + nextMs) / 2);
  return mid > prevMs && mid < nextMs ? mid : null;
}

/** The first meal with nothing logged yet — the target both the `n`
 * shortcut and the palette's food requests open. */
function firstEmptyMeal(
  byType: Record<IntakeType, IntakePayload[]>,
): IntakeType {
  return INTAKE_TYPES.find((t) => byType[t].length === 0) ?? 'breakfast';
}

export function DiaryPage({
  day,
  onDay,
  pick,
}: {
  /** The day the diary shows — owned above, so the command palette can
   * jump the diary anywhere from outside. */
  day: string;
  onDay: (day: string) => void;
  /** A food the palette asked to add, each request numbered so the same
   * food twice in a row still counts as a new one. The render-phase check
   * below drops it into the add form. */
  pick: { meal: Meal; seq: number } | null;
}) {
  const { remove, push } = useStore();
  const { intakes, activities, goals } = useRecords();
  const [editor, setEditor] = useState<EditorState | null>(null);
  // The diary entries the copy modal is working on — a whole meal section.
  // Copies land as fresh intakes on another meal or day.
  const [copy, setCopy] = useState<IntakePayload[] | null>(null);
  // Drag & drop: the entry's id while it flies, the meal section hovered as
  // the drop target, and the landing slot: the row the pointer is over, the
  // meal that row lives in, and which side of it the entry lands. The slot
  // is where the gap preview opens — rows from it down slide one row-height
  // aside — in the dragged entry's own meal or in a foreign one the entry
  // flies into, so a drop always lands exactly where the gap showed.
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<IntakeType | null>(null);
  const [dropRow, setDropRow] = useState<{
    meal: IntakeType;
    rowId: string;
    place: 'before' | 'after';
  } | null>(null);
  // How far the gap-preview rows slide: the dragged row's own height,
  // measured when the drag starts, while it is still laid out.
  const [shiftPx, setShiftPx] = useState(0);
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
  const { error, setError, run } = useSaveAction();

  // Whether the day's kcal-left nets out burned energy — a persisted switch
  // (lib/prefs.ts), off by default so the ring reads gross intake until the
  // user opts into the netting. The ring's hero and arc ride it; the burned
  // total stays its own line either way.
  const [countBurned, setCountBurned] = useCountBurned();

  const today = localDayKey(new Date());

  // The goal ring rides on the synced daily-kcal-goal snapshot, for every
  // day the diary shows: the same ring layout on every day keeps the
  // interface consistent (the old per-day fallback grid went with it). A
  // day with no synced goal at all keeps the plain totals grid.
  const syncedGoal = goals?.payload.kcalGoal ?? null;
  const ringGoal = syncedGoal != null && syncedGoal > 0 ? syncedGoal : null;

  // The macros' gram goals follow the phone's MacroCalc: the synced kcal
  // goal times the synced split — the app's 60/25/15 defaults when unset —
  // over the 4/4/9 kcal per gram.
  const macroGoals =
    ringGoal == null
      ? null
      : {
          carbs: (ringGoal * (goals?.payload.carbGoalPct ?? 0.6)) / KCAL_PER_G.carbs,
          fat: (ringGoal * (goals?.payload.fatGoalPct ?? 0.25)) / KCAL_PER_G.fat,
          protein:
            (ringGoal * (goals?.payload.proteinGoalPct ?? 0.15)) /
            KCAL_PER_G.protein,
        };

  // The web app has no food database of its own; the picker offers every
  // meal snapshot the user has logged or cooked, from intakes and recipes.
  const knownMeals = useKnownMeals();

  const dayIntakes = useMemo(
    () => intakes.filter((i) => payloadDay(i.dateTime) === day),
    [intakes, day],
  );

  // What each day of the week strip adds up to, in one pass over all
  // intakes: the kcal total, how many foods the day logged, and whether any
  // of them reported energy — the "—" rule at strip scale.
  const weekStats = useMemo(() => {
    const map = new Map<string, WeekDayStat>();
    for (const i of intakes) {
      const d = payloadDay(i.dateTime);
      const cur = map.get(d) ?? {
        kcal: 0,
        energyReported: false,
        count: 0,
      };
      cur.kcal += intakeTotals(i).kcal;
      if (i.meal.nutriments.energyKcal100 != null) cur.energyReported = true;
      cur.count += 1;
      map.set(d, cur);
    }
    return map;
  }, [intakes]);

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
    () => reportedNutrients(dayIntakes.map((i) => i.meal)),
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

  // The palette's food request: drop it into the add form for the first meal
  // with nothing logged yet. Handled during render — the way React prescribes
  // for state that follows a prop — so no effect races the request. An editor
  // already open keeps the keyboard; the request is simply discarded.
  const [handledPick, setHandledPick] = useState<typeof pick>(null);
  if (pick && pick !== handledPick) {
    setHandledPick(pick);
    if (!editor) {
      const type = firstEmptyMeal(byType);
      setEditor({
        type,
        existing: null,
        mealIntakes: byType[type],
        pick: pick.meal,
      });
    }
  }

  // The entry in flight, if any.
  const dragIntake =
    dragging == null
      ? null
      : (dayIntakes.find((x) => x.id === dragging) ?? null);

  // The gap preview for one meal's rows: a map of row id → how far the row
  // slides aside (one row-height) to open the space where the dragged entry
  // will drop. The gap opens inside the meal the landing slot lives in —
  // the entry's own meal when it hovers there, a foreign meal's rows when
  // the entry flies into them — and only while the pointer hovers that
  // meal's section; the slot follows the pointer as it walks the list, so
  // rows glide aside and back rather than snapping.
  const slideFor = (meal: IntakeType): Map<string, number> => {
    const slide = new Map<string, number>();
    if (
      dragging == null ||
      dragIntake == null ||
      dropTarget !== meal ||
      dropRow == null ||
      dropRow.meal !== meal
    ) {
      return slide;
    }
    const others = byType[meal].filter((x) => x.id !== dragging);
    const j = others.findIndex((x) => x.id === dropRow.rowId);
    if (j < 0) return slide;
    // The landing slot in the meal's list: the entry drops in above or
    // below the row under the pointer, and every row from the slot down
    // makes room by sliding one row-height aside.
    const at = dropRow.place === 'after' ? j + 1 : j;
    others.forEach((o, k) => {
      if (k >= at) slide.set(o.id, shiftPx);
    });
    return slide;
  };

  // Each meal section's headline: its kcal and the macros its foods actually
  // report — the rows' reported-only rule applied at section scale, so a
  // value no food reported never shows up as a real 0 (the phone app's
  // #1474 rule).
  const mealStats = useMemo(() => {
    const out = {} as Record<
      IntakeType,
      { kcal: number; energyReported: boolean; chips: MacroChip[] }
    >;
    for (const t of INTAKE_TYPES) {
      const list = byType[t];
      const totals = sumTotals(list.map(intakeTotals));
      const reported = reportedNutrients(list.map((i) => i.meal));
      out[t] = {
        kcal: totals.kcal,
        energyReported: reported.energy,
        chips: macroChipsFromTotals(totals, reported),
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

  function onDelete(intake: IntakePayload) {
    void run(() => remove('intake', intake.id, intake));
  }

  /** Move or re-time entries in place: the same record ids with new
   * payloads — in-place updates the phone syncs like any edit, never a
   * duplicate. The store mirrors each row locally the moment the write is
   * asked for, so the FLIP pass is bumped in that same batch: the rows glide
   * into their new slots at once, and the server writes confirm underneath
   * (rolling a row back if its write fails). */
  async function applyMoves(
    moves: { intake: IntakePayload; patch: Partial<IntakePayload> }[],
  ) {
    if (moves.length === 0) return;
    setError(null);
    const writes = moves.map(({ intake, patch }) =>
      push('intake', intake.id, { ...intake, ...patch }),
    );
    // Every row has landed locally — run the FLIP pass in this same batch so
    // the glide starts at once instead of after the server confirms.
    setFlipGen((g) => g + 1);
    const results = await Promise.allSettled(writes);
    const failed = results.find((r) => r.status === 'rejected');
    if (failed?.status === 'rejected') {
      setError(messageOf(failed.reason));
    }
  }

  /** Land the dragged entry in the gap's slot: above or below `targetRowId`
   * within `meal` — its own meal for a reorder, a foreign one for a move.
   * The diary is ordered by dateTime alone — the payload carries no sort
   * field — so the landing re-times records: the entry takes the slot the
   * gap preview showed when its new neighbours leave room for a timestamp
   * between them; when they don't — a copied meal's entries all share one
   * timestamp, and none exists between equal ones — the whole meal is re-
   * timed one second apart in the new order, so the slot means exactly what
   * it showed and the order comes out strict. A move into a foreign meal
   * rides the same update: the entry's meal changes alongside its time, in
   * one in-place write. The gap closes and the entry lands in one batch:
   * the rows mirror locally into their new order, the FLIP pass picks up
   * from the preview positions, and the lifted row fades in where the gap
   * opened. */
  function landInSlot(
    meal: IntakeType,
    targetRowId: string,
    place: 'before' | 'after',
  ) {
    if (dragging == null) return;
    const intake = dayIntakes.find((x) => x.id === dragging);
    if (intake == null) return;
    const current = byType[meal];
    const others = current.filter((x) => x.id !== dragging);
    const j = others.findIndex((x) => x.id === targetRowId);
    if (j < 0) return;
    // The meal in the order the drop asked for, entry slotted in above or
    // below the target row.
    const at = place === 'after' ? j + 1 : j;
    const ordered = [
      ...others.slice(0, at),
      intake,
      ...others.slice(at),
    ];
    // A drop that leaves the order as it is writes nothing — no record
    // churn, no animation.
    if (ordered.every((x, k) => x.id === current[k].id)) return;

    const msOf = (x: IntakePayload) => new Date(x.dateTime).getTime();
    const day = payloadDay(intake.dateTime);
    // A timestamp is only offered when it stays on the entry's day — a slot
    // that crossed midnight would move the entry to another diary, not
    // reorder it.
    const isoFor = (ms: number): string | null => {
      const iso = toLocalIso(new Date(ms));
      return payloadDay(iso) === day ? iso : null;
    };

    const moves: {
      intake: IntakePayload;
      patch: Partial<IntakePayload>;
    }[] = [];
    const prev = at > 0 ? ordered[at - 1] : null;
    const next = at + 1 < ordered.length ? ordered[at + 1] : null;
    if (prev != null && next != null) {
      const slot = slotBetween(msOf(prev), msOf(next));
      if (slot != null) {
        // Room between the neighbours: only the moved entry changes, into
        // their midpoint.
        const iso = isoFor(slot);
        if (iso == null) return;
        moves.push({ intake, patch: { dateTime: iso } });
      } else {
        // No room: re-time the whole meal, one second apart in the new
        // order from its earliest time — the only strictly ordered
        // assignment when entries share timestamps. The diary shows no
        // times and the phone reads minutes, so the seconds-long spread
        // is invisible.
        const anchor = Math.min(...ordered.map(msOf));
        for (let k = 0; k < ordered.length; k++) {
          const iso = isoFor(anchor + k * 1000);
          if (iso == null) return; // spread crosses midnight
          moves.push({ intake: ordered[k], patch: { dateTime: iso } });
        }
      }
    } else {
      // The entry lands at an end of the meal: one second off its one
      // neighbour, a slot no other entry can share (everything else sits
      // on the far side).
      const neighbour = prev ?? next;
      if (neighbour == null) return; // meal holds only this entry
      const iso = isoFor(
        prev != null ? msOf(prev) + 1000 : msOf(next as IntakePayload) - 1000,
      );
      if (iso == null) return;
      moves.push({ intake, patch: { dateTime: iso } });
    }

    // A move into a foreign meal rides the same in-place update: the
    // entry's meal changes alongside its new time.
    if (intake.type !== meal) {
      const mine = moves.find((m) => m.intake.id === intake.id);
      if (mine != null) mine.patch.type = meal;
    }

    captureRows();
    setDragging(null);
    setDropRow(null);
    setDropTarget(null);
    void applyMoves(moves);
  }

  // Where every diary row sits right now, by intake id — the FLIP pass's
  // "first" snapshot, taken at drop time while the old layout is still up.
  const flipRects = useRef<Map<string, DOMRect> | null>(null);
  const [flipGen, setFlipGen] = useState(0);

  function captureRows() {
    const map = new Map<string, DOMRect>();
    for (const el of document.querySelectorAll<HTMLElement>('.diary-row')) {
      const id = el.dataset.intakeId;
      if (id == null) continue;
      const r = el.getBoundingClientRect();
      // A row lifted off the list (display:none mid-drag) has no box —
      // leave it out so the FLIP pass fades it in where it lands instead
      // of sliding it in from nowhere.
      if (r.width === 0 && r.height === 0) continue;
      map.set(id, r);
    }
    flipRects.current = map;
  }

  // The FLIP pass: when a move lands, each row glides from its old spot to
  // its new one instead of popping. Keyed on flipGen — bumped in the same
  // batch the store mirrors the rows locally, so the glide starts at once —
  // so unrelated row changes never animate. Rows with no box at drop time
  // settle in with a soft fade instead: the lifted entry re-landing in the
  // gap it opened, or a row whose meal unfolded to receive it.
  useLayoutEffect(() => {
    const before = flipRects.current;
    flipRects.current = null;
    if (before == null) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const el of document.querySelectorAll<HTMLElement>('.diary-row')) {
      const id = el.dataset.intakeId;
      if (id == null) continue;
      const next = el.getBoundingClientRect();
      // A row lifted off the list (mid-drag) has no box — nothing to
      // animate for it.
      if (next.width === 0 && next.height === 0) continue;
      const prev = before.get(id);
      if (prev == null) {
        el.animate(
          [
            { opacity: 0.25, transform: 'scale(0.985)' },
            { opacity: 1, transform: 'none' },
          ],
          { duration: 220, easing: 'ease-out' },
        );
        continue;
      }
      const dx = prev.left - next.left;
      const dy = prev.top - next.top;
      if (dx === 0 && dy === 0) continue;
      el.animate(
        [
          { transform: `translate(${dx}px, ${dy}px)` },
          { transform: 'translate(0px, 0px)' },
        ],
        { duration: 260, easing: 'cubic-bezier(0.22, 0, 0, 1)' },
      );
    }
  }, [flipGen]);

  // Keyboard shortcuts: ← and → walk the days, t jumps back to today, and n
  // opens the add form for the first meal with nothing logged yet. They sit
  // out while a dialog is open — its own keys own the keyboard then — and
  // while the focus sits in a field, so typing is never hijacked.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          el.isContentEditable)
      )
        return;
      if (editor || copy || nutrition || facts) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onDay(shiftDayKey(day, -1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onDay(shiftDayKey(day, 1));
      } else if (e.key === 't') {
        onDay(today);
      } else if (e.key === 'n') {
        const type = firstEmptyMeal(byType);
        setEditor({ type, existing: null, mealIntakes: byType[type] });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // The open facts scope's numbers, ready for the modal: its aggregated
  // per-100 values and how many foods it covers.
  const factsNutrition = facts == null ? null : nutritionByScope[facts];
  const factsCount =
    facts == null
      ? 0
      : facts === 'day'
        ? dayIntakes.length
        : byType[facts].length;

  // The day's headline numbers, as the pieces the two layouts below need:
  // the plain grid (no synced goal) shows all five boxes; with a synced
  // goal the ring's center carries the energy and burned numbers instead,
  // and the three macros become rings — on every day alike.
  const energyItem = (
    <TotalItem
      label="Energy"
      value={dayReported.energy ? fmtKcal(totals.kcal) : '—'}
      unit="kcal"
      primary
    />
  );
  const carbItem = (
    <TotalItem
      label="Carbs"
      value={dayReported.carbs ? fmtNum(totals.carbs) : '—'}
      unit="g"
    />
  );
  const fatItem = (
    <TotalItem
      label="Fat"
      value={dayReported.fat ? fmtNum(totals.fat) : '—'}
      unit="g"
    />
  );
  const proteinItem = (
    <TotalItem
      label="Protein"
      value={dayReported.protein ? fmtNum(totals.protein) : '—'}
      unit="g"
    />
  );
  const burnedItem = (
    <TotalItem label="Burned" value={`−${fmtKcal(burned)}`} unit="kcal" />
  );
  const dayTotalItems = (
    <>
      {energyItem}
      {carbItem}
      {fatItem}
      {proteinItem}
      {burnedItem}
    </>
  );

  return (
    <>
      {error ? <Banner kind="error">{error}</Banner> : null}

      <div className="page-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            className="btn btn-sm"
            onClick={() => onDay(shiftDayKey(day, -1))}
            title="Previous day (←)"
          >
            ‹
          </button>
          <h2 style={{ minWidth: 190, textAlign: 'center' }}>
            {dayLabel(day)}
          </h2>
          <button
            className="btn btn-sm"
            onClick={() => onDay(shiftDayKey(day, 1))}
            title="Next day (→)"
          >
            ›
          </button>
          {day !== today ? (
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => onDay(today)}
              title="Today (t)"
            >
              Today
            </button>
          ) : null}
        </div>
        <DatePicker value={day} onChange={onDay} />
      </div>

      {/* The week strip: seven days around the selected one, each carrying
          its logged kcal. Click any cell — or press ←/→ — to travel; today
          keeps its dot, selected or not. */}
      <WeekStrip day={day} today={today} onDay={onDay} stats={weekStats} />

      {/* The day's own heading row: the totals below are the headline, and
          the ⓘ opens the whole day's full nutrient table. The "count burned"
          switch rides the right of the row, beside the ⓘ — it steers whether
          the ring's kcal left nets out burned energy, so it only shows when
          the ring layout is live (a synced goal); the no-goal grid already
          keeps eaten and burned as separate lines. */}
      <div className="section-title">
        <span>Day summary</span>
        <div className="section-title-side">
          {ringGoal != null && macroGoals != null ? (
            <label
              className="prefill-toggle"
              title="On: the day's kcal left nets out burned energy. Off: the ring reads gross intake against the goal."
            >
              <input
                type="checkbox"
                checked={countBurned}
                onChange={(e) => setCountBurned(e.target.checked)}
              />
              <span className="prefill-track" aria-hidden="true" />
              <span className="prefill-label">Count burned</span>
            </label>
          ) : null}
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
      </div>

      {ringGoal == null || macroGoals == null ? (
        <div className="totals">{dayTotalItems}</div>
      ) : (
        // With a synced goal: the kcal wheel leads the day and
        // sticks halfway out of a box holding the three macro rings —
        // eaten of goal and burned ride in the wheel's center. Every day
        // gets this layout, so switching days never swaps the interface.
        <div className="day-summary">
          <KcalGoalRing
            kcal={totals.kcal}
            burned={burned}
            goal={ringGoal}
            countBurned={countBurned}
          />
          <div className="macro-box">
            <div className="macro-rings">
              <MacroRing
                label="Carbs"
                grams={totals.carbs}
                goal={macroGoals.carbs}
                reported={dayReported.carbs}
                color="var(--macro-carbs)"
              />
              <MacroRing
                label="Fat"
                grams={totals.fat}
                goal={macroGoals.fat}
                reported={dayReported.fat}
                color="var(--macro-fat)"
              />
              <MacroRing
                label="Protein"
                grams={totals.protein}
                goal={macroGoals.protein}
                reported={dayReported.protein}
                color="var(--macro-protein)"
              />
            </div>
          </div>
        </div>
      )}

      {INTAKE_TYPES.map((type) => (
        <section
          key={type}
          className={`diary-meal${dropTarget === type ? ' is-drop-target' : ''}${dragging != null ? ' is-drag-active' : ''}${slideFor(type).size > 0 ? ' has-gap' : ''}`}
          // The gap's height rides to CSS as a custom property: while the
          // gap stands open the meal's card grows by exactly that much, so
          // the rows slid aside stay inside it.
          style={
            { '--drag-shift': `${shiftPx}px` } as CSSProperties
          }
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
            setDropRow(null);
            const intake = dayIntakes.find((x) => x.id === id);
            if (intake == null) return;
            // The pointer left the row boxes but kept a landing slot inside
            // this section — over the heading or padding, the entry's own
            // meal or a foreign one. The drop honors the slot the gap
            // preview showed, so the preview never promises a spot the drop
            // won't take.
            if (dropRow != null && dropRow.meal === type) {
              // Unfold the target meal so the landed row stays in view.
              setMealOpen((o) => ({ ...o, [type]: true }));
              landInSlot(type, dropRow.rowId, dropRow.place);
              return;
            }
            if (intake.type === type) return;
            // No slot previewed (an empty meal, say): the plain move — the
            // entry joins the meal at the spot its time already sorts to.
            // Unfold the target meal so the moved row stays in view.
            setMealOpen((o) => ({ ...o, [type]: true }));
            captureRows();
            void applyMoves([{ intake, patch: { type } }]);
          }}
        >
          {/* The pill IS the meal, and it replaces the old card
              wrapper: name toggle on the left, its mini summary — the
              kcal and the macros its foods report — and the actions on
              the right, one rounded bar. Folded, the bar is the whole
              meal; deployed, its rows unfurl beneath it, so a meal
              reads as one object — a pill, not a heading hovering over
              a separate block. */}
          <div
            className="meal-pill pill-straddle"
            onClick={(e) => {
              /* The whole bar toggles the meal's fold — a click anywhere on
                 the pill deploys or collapses it, the way the phone app's
                 tile works. The pill's own buttons (name toggle, pencil,
                 ⓘ, copy) act on their own, so their clicks are ignored
                 here rather than toggling twice. */
              if ((e.target as HTMLElement).closest('button')) return;
              setMealOpen((o) => ({ ...o, [type]: !o[type] }));
            }}
          >
            {/* The round, palette-colored pencil — the meal's edit action,
                straddling the pill's top-right corner the way the kcal
                wheel straddles the macro box's edge: the pill owns the
                meal's headline action. It opens the meal editor prefilled
                with this meal's current intakes. */}
            <button
              type="button"
              className="btn btn-add-round meal-pencil"
              onClick={() =>
                setEditor({
                  type,
                  existing: null,
                  mealIntakes: byType[type],
                })
              }
              title={`Edit ${INTAKE_LABELS[type]}`}
              aria-label={`Edit ${INTAKE_LABELS[type]}`}
            >
              <PencilIcon width={16} height={16} />
            </button>
            <button
              type="button"
              className="row-expand meal-toggle"
              aria-expanded={mealOpen[type]}
              onClick={() =>
                setMealOpen((o) => ({ ...o, [type]: !o[type] }))
              }
            >
              <ChevronDownIcon width={14} height={14} />
              {/* The meal's type icon before the name — the same icon the
                  summary windows wear, so the pill and its facts modal
                  read as one family. */}
              <MealTypeIcon
                type={type}
                width={15}
                height={15}
                className="meal-icon"
              />
              <span className="row-name">{INTAKE_LABELS[type]}</span>
            </button>
            <span className="meal-pill-summary">
              {byType[type].length > 0 ? (
                <>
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
                  <MacroChips chips={mealStats[type].chips} />
                </>
              ) : (
                <span className="muted small">
                  Nothing logged for this meal.
                </span>
              )}
            </span>
            {byType[type].length > 0 ? (
              <div className="section-title-side">
                <button
                  type="button"
                  className="btn btn-sm btn-icon"
                  onClick={() => setFacts(type)}
                  title="Full nutrition facts for this meal"
                  aria-label={`Nutrition facts for ${INTAKE_LABELS[type]}`}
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
                  title={`Copy this ${INTAKE_LABELS[type].toLowerCase()} to another meal or day`}
                  aria-label={`Copy ${INTAKE_LABELS[type]} to another meal or day`}
                >
                  <CopyIcon width={15} height={15} />
                </button>
              </div>
            ) : null}
          </div>
          {/* The rows live in a wrapper the fold animates: a 0fr → 1fr grid
              track plus an opacity fade, so deploy/collapse glides instead
              of snapping. The rows stay mounted either way — the track's
              height is what hides them — and inert keeps the folded rows
              out of the tab order and off the pointer. */}
          <div
            className={`meal-rows${mealOpen[type] ? ' is-open' : ''}`}
            inert={!mealOpen[type]}
          >
            <div className="meal-rows-inner">
              {byType[type].map((i) => {
                const t = intakeTotals(i);
                // The app labels intakes with the meal's own unit, not the
                // stored unit string — mirror that.
                const unitLabel = i.meal.mealUnit ?? 'g/ml';
                // Only macros the food actually reports become chips, so a
                // missing value never shows up as a real 0 (the phone
                // app's #1474 rule); the chips show what the logged amount
                // contains, the same math intakeTotals uses.
                const chips = macroChips(i.meal.nutriments, i.amount / 100);
                // How far the gap preview slides this row aside: one
                // row-height once the dragged entry's landing slot opens
                // above it.
                const slide = slideFor(type).get(i.id) ?? 0;
                return (
                  /* Clicking the row raises the item's nutrition summary —
                     the ⓘ button this replaces. The row's own buttons act
                     on their own, so their clicks are ignored here. */
                  <div
                    className={[
                      'row-item',
                      'diary-row',
                      dragging === i.id ? 'is-dragging' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    style={
                      slide > 0
                        ? { transform: `translateY(${slide}px)` }
                        : undefined
                    }
                    key={i.id}
                    data-intake-id={i.id}
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest('button')) return;
                      setNutrition(i);
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter' && e.key !== ' ') return;
                      e.preventDefault();
                      setNutrition(i);
                    }}
                    // The row is grabbable: within its meal, dropping it on
                    // another row reorders the list; dropping it on another
                    // meal's section moves it there. The id rides in the
                    // drag payload; the drops look it up in the day's entries.
                    draggable
                    title="Click for the nutrition summary — drag to reorder, or drop on another meal to move it"
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', i.id);
                      e.dataTransfer.effectAllowed = 'move';
                      // Measure the slide distance now, while the row is
                      // still laid out: the gap the preview opens is
                      // exactly one row tall.
                      setShiftPx(e.currentTarget.getBoundingClientRect().height);
                      // Let the browser snapshot the row for its drag
                      // image first — then lift it off the list and let
                      // the FLIP pass glide the rest up to close its
                      // slot, the way the card leaves a Trello board.
                      window.setTimeout(() => {
                        captureRows();
                        setDragging(i.id);
                        setFlipGen((g) => g + 1);
                      }, 0);
                    }}
                    onDragOver={(e) => {
                      if (dragging == null || dragging === i.id) {
                        setDropRow(null);
                        return;
                      }
                      // The row under the pointer is the landing slot —
                      // whether the entry flies home or in from another
                      // meal: the gap opens beside it, and the drop re-
                      // times the entry into this exact spot.
                      const rect = e.currentTarget.getBoundingClientRect();
                      const place =
                        e.clientY < rect.top + rect.height / 2
                          ? ('before' as const)
                          : ('after' as const);
                      setDropRow((d) =>
                        d != null &&
                        d.meal === type &&
                        d.rowId === i.id &&
                        d.place === place
                          ? d
                          : { meal: type, rowId: i.id, place },
                      );
                    }}
                    onDrop={(e) => {
                      if (dragging == null || dragging === i.id || i.type !== type) return;
                      e.preventDefault();
                      e.stopPropagation();
                      // The row under the pointer is the landing target;
                      // the gap preview's slot decides which side of it
                      // the entry lands.
                      landInSlot(
                        type,
                        i.id,
                        dropRow?.rowId === i.id ? dropRow.place : 'before',
                      );
                    }}
                    onDragEnd={() => {
                      setDragging(null);
                      setDropTarget(null);
                      setDropRow(null);
                    }}
                  >
                    {/* The picture rule in full: the photo (thumbnail or
                        main image), else the head-noun emoji, else the
                        meal's own type icon — the tile always carries
                        something, so rows keep their rhythm. */}
                    <MealThumb
                      meal={i.meal}
                      className="thumb"
                      emojiClassName="thumb thumb-emoji"
                      fallback={
                        <span className="thumb thumb-icon" aria-hidden="true">
                          <MealTypeIcon type={i.type} />
                        </span>
                      }
                    />
                    <div className="row-main">
                      <div className="row-title">{mealName(i.meal)}</div>
                      <div className="row-sub">
                        {fmtNum(i.amount)} {unitLabel}
                      </div>
                      <MacroChips chips={chips} />
                    </div>
                    <div className="row-value">
                      {fmtKcal(t.kcal)} <span className="unit">kcal</span>
                    </div>
                    <div className="row-actions">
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
                      {/* The round cross delete, two-step: cross → ? → ✓
                          before the entry leaves — no dialog. */}
                      <DeleteButton
                        label={`Delete ${mealName(i.meal)}`}
                        onRemove={() => void onDelete(i)}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      ))}

      {editor ? (
        <IntakeEditor
          initial={editor.existing}
          initialType={editor.type}
          knownMeals={knownMeals}
          existingIntakes={editor.mealIntakes}
          initialDate={day}
          initialPick={editor.pick}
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
          // The item's meal-type icon stands in when the food carries no
          // photo and no emoji.
          icon={<MealTypeIcon type={nutrition.type} />}
          columns={[
            { label: PER_100_FOOD, scale: 1 },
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
          food. No `meal` prop, so the head row carries the icon: the
          meal's own type icon, or the calendar for the whole day. */}
      {facts && factsNutrition ? (
        <NutritionModal
          title={
            facts === 'day' ? 'Day summary' : `${INTAKE_LABELS[facts]} total`
          }
          icon={
            facts === 'day' ? (
              <CalendarIcon />
            ) : (
              <MealTypeIcon type={facts} />
            )
          }
          description={`${factsCount} food${factsCount === 1 ? '' : 's'} · ${fmtNum(factsNutrition.totalWeightG)} g`}
          nutriments={factsNutrition.per100}
          columns={[
            { label: PER_100_FOOD, scale: 1 },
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