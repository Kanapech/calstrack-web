import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useStore } from '../state/store';
import { mealName, type Meal } from '../lib/protocol';
import { fmtKcal } from '../lib/format';
import { mealDedupeKey, mealPicture } from '../lib/meals';
import { messageOf } from '../lib/errors';
import {
  isBarcodeQuery,
  searchOffByBarcode,
  searchOpenFoodFacts,
  searchSupabaseFoods,
  sourceChipLabel,
  spSearchUnavailable,
} from '../lib/foodSearch';
import { CheckIcon, InfoIcon } from './icons';
import { ClearableInput } from './ui';
import { MacroChips } from './MacroChips';
import { macroChips } from '../lib/macroChips';
import { OffLink } from './OffLink';
import { NutritionModal } from './NutritionModal';

// Same tuning as the phone app's search-as-you-type: one remote request per
// typing pause, and nothing runs remotely until the query is two characters.
const DEBOUNCE_MS = 500;
const MIN_QUERY_LENGTH = 2;

/**
 * The picker's source tabs, mirroring the phone app's Add Meal source chips:
 * "My food" — every meal snapshot the user has logged or cooked — "Products"
 * (Open Food Facts) and "Food" (the Supabase food databases).
 */
type PickTab = 'mine' | 'products' | 'food';

const PICK_TABS: ReadonlyArray<{
  id: PickTab;
  label: string;
  placeholder: string;
}> = [
  { id: 'mine', label: 'My food', placeholder: 'Search your foods…' },
  {
    id: 'products',
    label: 'Products',
    placeholder: 'Search Open Food Facts, or enter a barcode…',
  },
  { id: 'food', label: 'Food', placeholder: 'Search the food databases…' },
];

/** One remote source's slice of the picker: independent loading/error so a
 * failing source never blanks the tab. `query` tags which search term the
 * state belongs to — while the user keeps typing, the previous term's state
 * reads as idle instead of showing stale results. */
interface SectionState {
  query: string;
  loading: boolean;
  error: string | null;
  /** The project has no food backend deployed — say so instead of an empty
   * list. */
  unavailable: boolean;
  meals: Meal[];
}

const IDLE_SECTION: SectionState = {
  query: '',
  loading: false,
  error: null,
  unavailable: false,
  meals: [],
};

/**
 * A food's picture: its product photo when it carries one, else the
 * head-noun emoji placeholder for photo-less backend foods (FDC/BLS ship
 * no images), else the optional fallback — the one picture rule, see
 * lib/meals.ts's mealPicture. The caller's classes own the slot's
 * footprint; OFF products are branded and keep their photo (or nothing).
 */
export function MealThumb({
  meal,
  className = 'pick-thumb',
  emojiClassName = 'pick-emoji',
  fallback,
}: {
  meal: Meal;
  /** The photo's classes — the caller's picture slot owns the footprint. */
  className?: string;
  /** The emoji's classes, the photo slot's size-sibling. */
  emojiClassName?: string;
  /** What to show when the meal carries neither a photo nor an emoji — a
   * meal-type icon tile in the diary's rows, say. None shows nothing. */
  fallback?: ReactNode;
}) {
  const { src, emoji } = mealPicture(meal);
  if (src) {
    return (
      <img
        className={className}
        src={src}
        alt=""
        loading="lazy"
        onError={(e) => {
          e.currentTarget.style.display = 'none';
        }}
      />
    );
  }
  if (emoji) {
    return (
      <span className={emojiClassName} aria-hidden="true">
        {emoji}
      </span>
    );
  }
  return fallback ?? null;
}

export function MealLine({
  meal,
  chip,
  amount,
}: {
  meal: Meal;
  chip?: string;
  /** The row's entered quantity in base units, when it has one — the chips
   * then show what that quantity contains instead of the per-100 g
   * reference. Search rows leave it unset. */
  amount?: number | null;
}) {
  const kcal = meal.nutriments.energyKcal100;
  // The three macros as chips — the diary rows' pattern — so they read at
  // a glance wherever the line appears. Only macros the food reports get
  // a chip. With an entered quantity, an energy chip joins them and all
  // values scale by the amount; without one, they are the per-100 g
  // reference.
  const hasAmount = amount != null && amount > 0;
  const scale = hasAmount ? amount / 100 : 1;
  const chips = macroChips(meal.nutriments, scale);
  return (
    <>
      <MealThumb meal={meal} />
      <span className="grow">
        <span className="row-title">
          {mealName(meal)}
          {chip ? (
            <>
              {' '}
              <span className="src-chip">{chip}</span>
            </>
          ) : null}
        </span>
        <span className="row-sub">
          {meal.brands ? `${meal.brands} · ` : ''}
          {kcal != null ? `${fmtKcal(kcal)} kcal/100 g` : 'no energy data'}
        </span>
        {hasAmount && kcal != null ? (
          <MacroChips
            chips={chips}
            prefix={
              <span className="macro-chip">
                <span>
                  <b>{fmtKcal(kcal * scale)}</b> kcal
                </span>
              </span>
            }
          />
        ) : (
          <MacroChips chips={chips} />
        )}
      </span>
    </>
  );
}

/** One search-result row. In multi mode the row toggles into the editor's
 * picked list and shows a check; in single mode it commits the choice.
 * The ⓘ button is a sibling of the row button, never a child — buttons
 * cannot nest — so tapping it opens the facts without picking the food.
 * `active` marks the row the arrows highlight and Enter picks; hovering
 * moves the highlight the way the palette's list does. */
function PickRow({
  meal,
  chip,
  picked,
  multi,
  active,
  onPick,
  onInfo,
  onHover,
}: {
  meal: Meal;
  chip?: string;
  picked: boolean;
  multi: boolean;
  active?: boolean;
  onPick: () => void;
  onInfo: () => void;
  onHover?: () => void;
}) {
  return (
    <div
      className={`pick-item${picked ? ' picked' : ''}${active ? ' is-active' : ''}`}
      onMouseEnter={onHover}
    >
      <button
        type="button"
        className="pick-main"
        aria-pressed={multi ? picked : undefined}
        onClick={onPick}
      >
        <MealLine meal={meal} chip={chip} />
        {picked ? (
          <span className="pick-check">
            <CheckIcon width={14} height={14} />
          </span>
        ) : null}
      </button>
      <button
        type="button"
        className="btn btn-sm btn-icon pick-info"
        onClick={onInfo}
        title="Full nutrition facts"
        aria-label={`Nutrition facts for ${mealName(meal)}`}
      >
        <InfoIcon width={15} height={15} />
      </button>
    </div>
  );
}

/**
 * Tabbed search-and-pick, mirroring the phone app's Add Meal screen. The
 * "My food" tab lists every meal snapshot the user has logged or cooked and
 * searches them locally. "Products" searches Open Food Facts, and "Food"
 * searches the Supabase food databases through the same `search_food_summary`
 * RPC the phone app uses — one source per tab, so switching tabs never mixes
 * the two. A query shaped like a product barcode skips the text search and
 * looks the product up directly on OFF, like the phone's scanner. Remote
 * results are debounced and deduped against the known meals; a failing source
 * only affects its own tab. The editors that allow it add a manual-entry
 * escape hatch for misses.
 *
 * With `multi`, clicks toggle rows into the caller's picked list (marked with
 * `picked`) instead of committing a single choice — the add-intake editor
 * uses that to log several foods at once.
 */
export function MealPicker({
  meals,
  onSelect,
  multi = false,
  picked = [],
  onToggle,
  onSubmit,
  onMoveRight,
  searchInputRef,
  toolbar,
}: {
  meals: Meal[];
  /** Single mode: the meal the user committed to. Unused when `multi`. */
  onSelect?: (meal: Meal) => void;
  /** Multi-select mode: rows toggle instead of committing. */
  multi?: boolean;
  /** The meals currently picked (multi mode only) — they show a check. */
  picked?: Meal[];
  onToggle?: (meal: Meal) => void;
  /** The host dialog's save, fired when Enter lands on an already-picked
   * row in multi mode: picking and saving both live on Enter, so the
   * keyboard never has to leave the search box to commit. */
  onSubmit?: () => void;
  /** Called when → leaves the search box for the picked list beside it —
   * the host moves focus to the picked pane. Omit to keep → as caret
   * movement. */
  onMoveRight?: () => void;
  /** The host's ref to the search input, so it can return focus here when
   * ← leaves the picked list for the search pane. */
  searchInputRef?: RefObject<HTMLInputElement | null>;
  /** Optional slot rendered as a right-aligned row between the source tabs
   * and the search — the intake editor puts its prefill switch there. */
  toolbar?: ReactNode;
}) {
  const { client } = useStore();
  const [tab, setTab] = useState<PickTab>('mine');
  const [query, setQuery] = useState('');
  const [foods, setFoods] = useState<SectionState>(IDLE_SECTION);
  const [off, setOff] = useState<SectionState>(IDLE_SECTION);
  // The row whose ⓘ was tapped — the picker's own nutrition-facts modal.
  // It renders over whatever editor hosts the picker; the modal stack keeps
  // Escape closing only the top layer.
  const [infoMeal, setInfoMeal] = useState<Meal | null>(null);
  // The result row the arrows highlight and Enter picks — the palette's
  // walk inside the picker. The walk is keyed by query and tab: a new query
  // or tab reads the stale index as 0, so the walk restarts at the top
  // without an effect resetting it.
  const walkKey = `${tab}:${query}`;
  const [walk, setWalk] = useState<{ key: string; idx: number }>({
    key: walkKey,
    idx: 0,
  });
  const active = walk.key === walkKey ? walk.idx : 0;
  const listRef = useRef<HTMLDivElement>(null);

  // "/" jumps to the search box from anywhere in the picker — the diary's
  // shortcut convention. Typing "/" inside a field is left alone, and the
  // picker's own facts modal owns the keyboard while it is open.
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key !== '/' ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.isComposing ||
        infoMeal != null
      )
        return;
      const el = e.target as HTMLElement | null;
      if (
        el &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          el.isContentEditable)
      )
        return;
      e.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [infoMeal]);

  const trimmed = query.trim();
  const q = trimmed.toLowerCase();
  const remoteActive = q.length >= MIN_QUERY_LENGTH;
  const activeQuery = remoteActive ? trimmed : null;
  // A query shaped like a product barcode gets a direct OFF product lookup
  // instead of a text search — the same shortcut the phone's scanner takes.
  const barcodeMode = remoteActive && isBarcodeQuery(trimmed);

  // A query that turns into a barcode jumps to the Products tab, where the
  // lookup runs — but only on the way in, so the barcode sitting in the box
  // never drags the user back to a tab they chose themselves.
  const wasBarcode = useRef(false);
  useEffect(() => {
    if (barcodeMode && !wasBarcode.current) setTab('products');
    wasBarcode.current = barcodeMode;
  }, [barcodeMode]);

  const localMatches = useMemo(
    () =>
      (q
        ? meals.filter((m) =>
            `${mealName(m)} ${m.brands ?? ''} ${m.code ?? ''}`
              .toLowerCase()
              .includes(q),
          )
        : meals
      ).slice(0, 60),
    [meals, q],
  );

  // The active remote tab's state: Products reads Open Food Facts, Food
  // reads the databases ("My food" never looks at either). While the state
  // still belongs to an older query — the debounce hasn't fired yet — it
  // reads as a searching hint instead of stale results; with remote search
  // off, it reads as idle. Inlined rather than a helper: passing the query
  // to a function that returns this shape made the compiler drop the memos'
  // manual memoization (react/preserve-manual-memoization).
  const section = tab === 'food' ? foods : off;
  const sectionView =
    activeQuery == null
      ? IDLE_SECTION
      : section.query !== activeQuery
        ? { ...IDLE_SECTION, query: activeQuery, loading: true }
        : section;

  // Debounced remote search — only the active tab's source runs, the way the
  // phone app loads the bloc of the selected chip. A response that arrives
  // after a newer query, a tab switch, or an unmount is dropped.
  useEffect(() => {
    if (!remoteActive || tab === 'mine') return;
    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const runSupabase = async () => {
        if (!client) {
          // Signed out: no client to search through — mark the section
          // unavailable rather than spinning forever.
          setFoods({ query: trimmed, loading: false, error: null, unavailable: true, meals: [] });
          return;
        }
        setFoods({ query: trimmed, loading: true, error: null, unavailable: false, meals: [] });
        try {
          const found = await searchSupabaseFoods(client, trimmed);
          if (!cancelled)
            setFoods({ query: trimmed, loading: false, error: null, unavailable: false, meals: found });
        } catch (e) {
          if (cancelled) return;
          setFoods(
            spSearchUnavailable(e)
              ? { query: trimmed, loading: false, error: null, unavailable: true, meals: [] }
              : { query: trimmed, loading: false, error: messageOf(e), unavailable: false, meals: [] },
          );
        }
      };
      const runOff = async () => {
        setOff({ query: trimmed, loading: true, error: null, unavailable: false, meals: [] });
        try {
          const found = barcodeMode
            ? await searchOffByBarcode(trimmed, controller.signal)
            : await searchOpenFoodFacts(trimmed, controller.signal);
          if (!cancelled)
            setOff({ query: trimmed, loading: false, error: null, unavailable: false, meals: found });
        } catch (e) {
          if (cancelled || controller.signal.aborted) return;
          setOff({ query: trimmed, loading: false, error: messageOf(e), unavailable: false, meals: [] });
        }
      };
      // Barcode mode swaps the OFF text search for a direct product lookup;
      // the food-database RPC never runs against a barcode.
      if (barcodeMode || tab === 'products') {
        void runOff();
      } else {
        void runSupabase();
      }
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [remoteActive, trimmed, client, barcodeMode, tab]);

  // Drop remote rows that duplicate a known meal (same barcode or name) —
  // the user picks one row, and the known snapshot already carries whatever
  // they logged with.
  const remoteShown = useMemo(() => {
    const seen = new Set<string>();
    for (const m of meals) {
      const k = mealDedupeKey(m);
      if (k) seen.add(k);
    }
    const out: Meal[] = [];
    for (const m of sectionView.meals) {
      const k = mealDedupeKey(m);
      if (k) {
        if (seen.has(k)) continue;
        seen.add(k);
      }
      out.push(m);
    }
    return out;
  }, [meals, sectionView.meals]);

  // The rows the arrows walk and Enter picks: the active tab's list —
  // local matches on "My food", the deduped remote results on the other
  // two tabs (empty while a query is too short or the source is down).
  const visibleMeals =
    tab === 'mine' ? localMatches : remoteActive ? remoteShown : [];
  const activeIdx =
    visibleMeals.length === 0 ? 0 : Math.min(active, visibleMeals.length - 1);

  // Keep the highlighted row in view as the arrows walk — the palette's
  // pattern.
  useEffect(() => {
    listRef.current
      ?.querySelector('.pick-item.is-active')
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx]);

  // Dedupe keys of the picked meals — the same identity the remote
  // deduping uses, so a picked row is recognised wherever it is found.
  const pickedKeys = useMemo(() => {
    const keys = new Set<string>();
    if (multi) {
      for (const m of picked) {
        const k = mealDedupeKey(m);
        if (k) keys.add(k);
      }
    }
    return keys;
  }, [multi, picked]);

  const isPicked = (meal: Meal): boolean => {
    const k = mealDedupeKey(meal);
    return k !== '' && pickedKeys.has(k);
  };

  const onPick = (meal: Meal) => {
    if (multi) onToggle?.(meal);
    else onSelect?.(meal);
  };

  /** Loading / error / rows / empty for whichever remote tab is active. */
  const renderRemote = (state: SectionState, emptyNote: string) => (
    <>
      {state.loading && remoteShown.length === 0 ? (
        <div className="pick-note">Searching…</div>
      ) : null}
      {state.error ? (
        <div className="pick-note pick-note-error">{state.error}</div>
      ) : null}
      {remoteShown.map((meal, i) => (
        <PickRow
          key={`${meal.code ?? mealName(meal)}-${i}`}
          meal={meal}
          chip={sourceChipLabel(meal)}
          picked={isPicked(meal)}
          multi={multi}
          active={i === activeIdx}
          onHover={() => setWalk({ key: walkKey, idx: i })}
          onPick={() => onPick(meal)}
          onInfo={() => setInfoMeal(meal)}
        />
      ))}
      {!state.loading && !state.error && remoteShown.length === 0 ? (
        <div className="pick-note">{emptyNote}</div>
      ) : null}
    </>
  );

  const activeTab = PICK_TABS.find((t) => t.id === tab)!;

  return (
    <>
      {/* Tabs and the caller's slot share one row: the source tabs keep the
          left, the slot — the intake editor's prefill switch — rides the
          right, so nothing costs the search a second row. */}
      <div className="pick-head">
        <div className="pick-tabs" role="tablist" aria-label="Food source">
          {PICK_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`tab${tab === t.id ? ' active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        {toolbar ? <div className="pick-toolbar">{toolbar}</div> : null}
      </div>
      <ClearableInput
        ref={(el) => {
          searchRef.current = el;
          if (searchInputRef) searchInputRef.current = el;
        }}
        type="text"
        className="search-input"
        placeholder={activeTab.placeholder}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        // The box owns its Enter — the hosting dialog's Enter handler skips
        // it (data-enter-ignore) — and the arrows walk the results below.
        data-enter-ignore=""
        onKeyDown={(e) => {
          // IME composition owns Enter and the arrows while composing.
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setWalk({
              key: walkKey,
              idx:
                visibleMeals.length === 0
                  ? 0
                  : (active + 1) % visibleMeals.length,
            });
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setWalk({
              key: walkKey,
              idx:
                visibleMeals.length === 0
                  ? 0
                  : (active - 1 + visibleMeals.length) % visibleMeals.length,
            });
          } else if (e.key === 'ArrowRight') {
            // → at the end of the query leaves the search for the picked
            // list beside it; mid-text it stays caret movement.
            const el = e.currentTarget;
            const atEnd =
              el.selectionStart === el.value.length &&
              el.selectionEnd === el.value.length;
            if (atEnd && onMoveRight) {
              e.preventDefault();
              onMoveRight();
            }
          } else if (e.key === 'Enter') {
            // Ctrl/⌘+Enter belongs to the dialog's save chord — leave it
            // to the Modal's handler.
            if (e.ctrlKey || e.metaKey) return;
            e.preventDefault();
            const meal = visibleMeals[activeIdx];
            if (!meal) return;
            // Enter on an already-picked row saves the dialog instead of
            // toggling the food back out: picking and saving both live on
            // Enter, so the keyboard never leaves the search box to
            // commit. Toggling a row out stays a click.
            if (multi && isPicked(meal) && onSubmit) {
              onSubmit();
              return;
            }
            onPick(meal);
          }
        }}
        autoFocus
      />
      <div className="pick-list" ref={listRef}>
        {tab === 'mine' ? (
          localMatches.length > 0 ? (
            localMatches.map((meal, i) => (
              <PickRow
                key={`local-${meal.code ?? mealName(meal)}-${i}`}
                meal={meal}
                picked={isPicked(meal)}
                multi={multi}
                active={i === activeIdx}
                onHover={() => setWalk({ key: walkKey, idx: i })}
                onPick={() => onPick(meal)}
                onInfo={() => setInfoMeal(meal)}
              />
            ))
          ) : (
            <div className="pick-note">
              {q
                ? 'No matching food.'
                : 'Nothing logged yet — search Products or Food, or create a custom food below.'}
            </div>
          )
        ) : !remoteActive ? (
          <div className="pick-note">
            {tab === 'products'
              ? 'Type at least two characters to search Open Food Facts, or enter a product barcode.'
              : 'Type at least two characters to search the food databases.'}
          </div>
        ) : tab === 'products' ? (
          renderRemote(
            sectionView,
            barcodeMode
              ? 'No product found for this barcode.'
              : 'No products found.',
          )
        ) : sectionView.unavailable ? (
          <div className="pick-note">
            No food database backend is deployed for this project.
          </div>
        ) : (
          renderRemote(sectionView, 'No foods found.')
        )}
      </div>
      {infoMeal ? (
        <NutritionModal
          title={mealName(infoMeal)}
          meal={infoMeal}
          nutriments={infoMeal.nutriments}
          // No amount in play yet on a search row — the per-100 reference
          // is the whole story; the editor's rows add the logged amount.
          columns={[{ label: 'Per 100 g/ml', scale: 1 }]}
          onClose={() => setInfoMeal(null)}
        />
      ) : null}
    </>
  );
}

/** Read-only summary of the chosen meal, with a way back to the picker. */
export function MealSummary({
  meal,
  onChange,
  onInfo,
}: {
  meal: Meal;
  onChange: () => void;
  /** When set, an ⓘ button opens the food's full nutrition facts. */
  onInfo?: () => void;
}) {
  const n = meal.nutriments;
  // The three macros as scannable chips — the diary rows' pattern — so the
  // numbers read at a glance instead of as a run-on sentence. Only the
  // macros the food actually reports get a chip.
  const chips = macroChips(n);
  return (
    <div className="card" style={{ margin: '8px 0 12px', padding: 12 }}>
      <div className="row-item" style={{ padding: 0, border: 'none' }}>
        {/* The one picture rule, at the summary card's footprint. */}
        <MealThumb
          meal={meal}
          className="summary-thumb"
          emojiClassName="summary-emoji"
        />
        <div className="row-main">
          <div className="row-title">{mealName(meal)}</div>
          <div className="row-sub">
            {meal.brands ? `${meal.brands} · ` : ''}
            {n.energyKcal100 != null
              ? `${fmtKcal(n.energyKcal100)} kcal per 100 g`
              : 'no energy data'}
          </div>
          <MacroChips chips={chips} />
          {/* OFF products link through to their page on the Open Food Facts
              site; custom and backend foods have none, so the link simply
              does not render. */}
          <OffLink meal={meal} />
        </div>
        {onInfo ? (
          <button
            type="button"
            className="btn btn-sm btn-icon"
            onClick={onInfo}
            title="Full nutrition facts"
            aria-label={`Nutrition facts for ${mealName(meal)}`}
          >
            <InfoIcon width={15} height={15} />
          </button>
        ) : null}
        <button type="button" className="btn btn-sm btn-ghost" onClick={onChange}>
          Change
        </button>
      </div>
    </div>
  );
}