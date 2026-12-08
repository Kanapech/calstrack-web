import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../state/store';
import { mealName, type Meal } from '../lib/protocol';
import { fmtKcal, fmtNum } from '../lib/format';
import { mealDedupeKey } from '../lib/meals';
import { resolveFoodEmoji } from '../lib/foodEmoji';
import {
  FOOD_SOURCE_SHORT_NAMES,
  isBarcodeQuery,
  searchOffByBarcode,
  searchOpenFoodFacts,
  searchSupabaseFoods,
  spSearchUnavailable,
} from '../lib/foodSearch';

// Same tuning as the phone app's search-as-you-type: one remote request per
// typing pause, and nothing runs remotely until the query is two characters.
const DEBOUNCE_MS = 500;
const MIN_QUERY_LENGTH = 2;

/** One remote source's slice of the picker: independent loading/error so a
 * failing source never blanks the other or the local list. `query` tags
 * which search term the state belongs to — while the user keeps typing, the
 * previous term's state reads as idle instead of showing stale results. */
interface SectionState {
  query: string;
  loading: boolean;
  error: string | null;
  /** The project has no food backend deployed — hide the section entirely. */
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

/** The state to render for one section: its own if it belongs to the active
 * query, a searching hint while the debounce hasn't fired for it yet, or
 * idle when remote search is off. */
function currentSection(s: SectionState, activeQuery: string | null): SectionState {
  if (activeQuery == null) return IDLE_SECTION;
  if (s.query !== activeQuery) {
    return { ...IDLE_SECTION, query: activeQuery, loading: true };
  }
  return s;
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Compact source label for a result chip. */
function sourceChipLabel(meal: Meal): string {
  if (meal.source === 'off') return 'Open Food Facts';
  const backend = meal.backendSource;
  return (backend && FOOD_SOURCE_SHORT_NAMES[backend]) || backend || 'Food database';
}

function MealLine({ meal, chip }: { meal: Meal; chip?: string }) {
  const kcal = meal.nutriments.energyKcal100;
  // Backend reference foods (FDC/BLS/…) ship no photos, so mirror the phone
  // app's MealItemCard fallback: a head-noun emoji placeholder in the
  // thumbnail slot. OFF products are branded and keep their photo (or
  // nothing); custom and recipe rows are untouched.
  const emoji =
    meal.source === 'fdc' && !meal.thumbnailImageUrl
      ? resolveFoodEmoji(mealName(meal))
      : null;
  return (
    <>
      {meal.thumbnailImageUrl ? (
        <img
          className="pick-thumb"
          src={meal.thumbnailImageUrl}
          alt=""
          loading="lazy"
          onError={(e) => {
            e.currentTarget.style.display = 'none';
          }}
        />
      ) : emoji ? (
        <span className="pick-emoji" aria-hidden="true">
          {emoji}
        </span>
      ) : null}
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
      </span>
    </>
  );
}

/**
 * Search-and-pick over the user's known meal snapshots plus two remote
 * sources: the Supabase food databases (the same `search_food_summary`
 * backend the phone app searches) and Open Food Facts. A query shaped like
 * a product barcode skips the text search and looks the product up directly
 * on OFF, like the phone's scanner. Remote results are debounced, deduped
 * against the known meals, and settle independently — one source failing
 * leaves the other and the local list intact. The editors that allow it add
 * a manual-entry escape hatch for misses.
 */
export function MealPicker({
  meals,
  onSelect,
}: {
  meals: Meal[];
  onSelect: (meal: Meal) => void;
}) {
  const { client } = useStore();
  const [query, setQuery] = useState('');
  const [foods, setFoods] = useState<SectionState>(IDLE_SECTION);
  const [off, setOff] = useState<SectionState>(IDLE_SECTION);

  const trimmed = query.trim();
  const q = trimmed.toLowerCase();
  const remoteActive = q.length >= MIN_QUERY_LENGTH;
  const activeQuery = remoteActive ? trimmed : null;
  // A query shaped like a product barcode gets a direct OFF product lookup
  // instead of a text search — the same shortcut the phone's scanner takes.
  const barcodeMode = remoteActive && isBarcodeQuery(trimmed);

  // In barcode mode the food-database section is hidden outright — a
  // numeric barcode can't match a food title, so there is nothing to find.
  const foodsNow = barcodeMode
    ? { ...IDLE_SECTION, query: trimmed, unavailable: true }
    : currentSection(foods, activeQuery);
  const offNow = currentSection(off, activeQuery);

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

  // Debounced remote search. Each source settles on its own; a response
  // that arrives after a newer query (or an unmount) is dropped.
  useEffect(() => {
    if (!remoteActive) return;
    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const runSupabase = async () => {
        if (!client) {
          // Signed out: no client to search through — keep the section out
          // of the way rather than spinning forever.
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
      // Barcode mode swaps the OFF text search for a direct product lookup
      // and skips the food-database RPC entirely.
      if (!barcodeMode) void runSupabase();
      void runOff();
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [remoteActive, trimmed, client, barcodeMode]);

  // Drop remote rows that duplicate a known meal (same barcode or name) or
  // an earlier remote section — the user picks one row, and the known
  // snapshot already carries whatever they logged with.
  const { foodsShown, offShown } = useMemo(() => {
    const seen = new Set<string>();
    for (const m of meals) {
      const k = mealDedupeKey(m);
      if (k) seen.add(k);
    }
    const take = (list: Meal[]): Meal[] => {
      const out: Meal[] = [];
      for (const m of list) {
        const k = mealDedupeKey(m);
        if (k) {
          if (seen.has(k)) continue;
          seen.add(k);
        }
        out.push(m);
      }
      return out;
    };
    return { foodsShown: take(foodsNow.meals), offShown: take(offNow.meals) };
  }, [meals, foodsNow.meals, offNow.meals]);

  const renderSection = (
    title: string,
    state: SectionState,
    shown: Meal[],
    emptyNote = 'No matches.',
  ) => {
    if (!remoteActive || state.unavailable) return null;
    return (
      <>
        <div className="pick-section">{title}</div>
        {state.loading && shown.length === 0 ? (
          <div className="pick-note">Searching…</div>
        ) : null}
        {state.error ? (
          <div className="pick-note pick-note-error">{state.error}</div>
        ) : null}
        {shown.map((meal, i) => (
          <button
            type="button"
            key={`${title}-${meal.code ?? mealName(meal)}-${i}`}
            className="pick-item"
            onClick={() => onSelect(meal)}
          >
            <MealLine meal={meal} chip={sourceChipLabel(meal)} />
          </button>
        ))}
        {!state.loading && !state.error && shown.length === 0 ? (
          <div className="pick-note">{emptyNote}</div>
        ) : null}
      </>
    );
  };

  const everythingEmpty =
    localMatches.length === 0 &&
    foodsShown.length === 0 &&
    offShown.length === 0 &&
    !foodsNow.loading &&
    !offNow.loading &&
    !foodsNow.error &&
    !offNow.error &&
    !foodsNow.unavailable;

  return (
    <>
      <input
        type="text"
        className="search-input"
        placeholder="Search your foods, food databases, Open Food Facts, or a barcode…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        autoFocus
      />
      <div className="pick-list">
        {localMatches.length > 0 ? (
          <>
            <div className="pick-section">Your foods</div>
            {localMatches.map((meal, i) => (
              <button
                type="button"
                key={`local-${meal.code ?? mealName(meal)}-${i}`}
                className="pick-item"
                onClick={() => onSelect(meal)}
              >
                <MealLine meal={meal} />
              </button>
            ))}
          </>
        ) : null}

        {renderSection('Food databases', foodsNow, foodsShown)}
        {renderSection(
          barcodeMode ? 'Barcode lookup' : 'Open Food Facts',
          offNow,
          offShown,
          barcodeMode ? 'No product found for this barcode.' : undefined,
        )}

        {everythingEmpty ? (
          <div className="empty small">
            No matching food. Create a custom one instead.
          </div>
        ) : null}
      </div>
    </>
  );
}

/** Read-only summary of the chosen meal, with a way back to the picker. */
export function MealSummary({
  meal,
  onChange,
}: {
  meal: Meal;
  onChange: () => void;
}) {
  const n = meal.nutriments;
  // Product picture when the meal carries one (OFF products and backend
  // foods with images); thumbnails first — they are what the rest of the
  // app shows, and they load lighter than the full-size front image.
  const image = meal.thumbnailImageUrl ?? meal.mainImageUrl;
  // Same head-noun fallback as the picker rows: photo-less backend foods
  // get their emoji in the picture slot instead of an empty gap.
  const emoji =
    !image && meal.source === 'fdc' ? resolveFoodEmoji(mealName(meal)) : null;
  return (
    <div className="card" style={{ margin: '8px 0 12px', padding: 12 }}>
      <div className="row-item" style={{ padding: 0, border: 'none' }}>
        {image ? (
          <img
            className="summary-thumb"
            src={image}
            alt=""
            loading="lazy"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
        ) : emoji ? (
          <span className="summary-emoji" aria-hidden="true">
            {emoji}
          </span>
        ) : null}
        <div className="row-main">
          <div className="row-title">{mealName(meal)}</div>
          <div className="row-sub">
            {meal.brands ? `${meal.brands} · ` : ''}
            {fmtNum(n.energyKcal100)} kcal · {fmtNum(n.carbohydrates100)} g
            carbs · {fmtNum(n.fat100)} g fat · {fmtNum(n.proteins100)} g
            protein per 100 g
          </div>
        </div>
        <button type="button" className="btn btn-sm btn-ghost" onClick={onChange}>
          Change
        </button>
      </div>
    </div>
  );
}