import { useState } from 'react';
import { mealName, type Meal } from '../lib/protocol';
import { fmtKcal, fmtNum } from '../lib/format';

function MealLine({ meal }: { meal: Meal }) {
  const kcal = meal.nutriments.energyKcal100;
  return (
    <>
      <span className="grow">
        <span className="row-title">{mealName(meal)}</span>
        <span className="row-sub">
          {meal.brands ? `${meal.brands} · ` : ''}
          {kcal != null ? `${fmtKcal(kcal)} kcal/100 g` : 'no energy data'}
        </span>
      </span>
    </>
  );
}

/**
 * Search-and-pick over the known meal snapshots. The web app has no food
 * database of its own — it offers everything the user has logged or cooked
 * before, plus (in the editors that allow it) a manual-entry escape hatch.
 */
export function MealPicker({
  meals,
  onSelect,
}: {
  meals: Meal[];
  onSelect: (meal: Meal) => void;
}) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const filtered = (q
    ? meals.filter((m) =>
        `${mealName(m)} ${m.brands ?? ''} ${m.code ?? ''}`
          .toLowerCase()
          .includes(q),
      )
    : meals
  ).slice(0, 60);

  return (
    <>
      <input
        type="text"
        className="search-input"
        placeholder="Search your foods…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        autoFocus
      />
      <div className="pick-list">
        {filtered.map((meal, i) => (
          <button
            type="button"
            key={`${meal.code ?? mealName(meal)}-${i}`}
            className="pick-item"
            onClick={() => onSelect(meal)}
          >
            <MealLine meal={meal} />
          </button>
        ))}
        {filtered.length === 0 ? (
          <div className="empty small">
            No logged food matches. Create a custom one instead.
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
  return (
    <div className="card" style={{ margin: '8px 0 12px', padding: 12 }}>
      <div className="row-item" style={{ padding: 0, border: 'none' }}>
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