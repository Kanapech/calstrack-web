import { useState, type ReactNode } from 'react';

/**
 * Smooth cubic-bezier path through `pts`, the way fl_chart's curved lines
 * read: every segment's control points come from the Catmull-Rom tangents
 * of its neighbours, so the line sweeps roundish through each point instead
 * of kinking at it. The first and last segments clamp their tangent
 * neighbour to the endpoint, so the curve starts and ends exactly on the
 * first and last reading.
 */
function smoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return '';
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(i - 1, 0)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(i + 2, pts.length - 1)];
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

/** Straight-segment path through `pts` — the `smooth={false}` line. */
function linePath(pts: { x: number; y: number }[]): string {
  return pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(' ');
}

/**
 * The app's one line chart, hand-rolled in SVG with no chart library:
 * colors come from CSS variables, so both themes and the user's accent tint
 * apply for free. The Trends and Weight pages draw through this — the same
 * area wash, dot and hit-target geometry, crosshair, and tooltip placement
 * rules (clamped inside the card, flipped under the point when the point
 * itself is high) on every chart.
 *
 * `points` arrive in viewBox units in draw order — the caller owns the
 * value→pixel mapping — plus optional `children` for chart-specific
 * decorations (a reference line, corner labels) drawn inside the SVG, and a
 * `tooltip` renderer for the hovered point's readout.
 */
export function LineChart({
  points,
  width = 640,
  height = 160,
  pad = 12,
  smooth = true,
  dotR = 3,
  ariaLabel,
  tooltip,
  children,
}: {
  /** The plotted points in viewBox units, in draw order. */
  points: { x: number; y: number }[];
  width?: number;
  height?: number;
  pad?: number;
  /** Curved (Catmull-Rom) line; false draws straight segments. */
  smooth?: boolean;
  /** The visible dot radius; the invisible hit target pads around it. */
  dotR?: number;
  ariaLabel: string;
  /** The tooltip's content for the hovered point — its rows, stacked. */
  tooltip: (index: number) => ReactNode;
  /** SVG decorations (reference lines, corner labels) drawn under the dots. */
  children?: ReactNode;
}) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length === 0) return null;

  // The fat invisible hit target: the dots themselves are 1–3 px in a
  // 640-wide viewBox, far too small to catch a cursor.
  const hitR = Math.max(dotR + 7, 11);
  const line = smooth ? smoothPath(points) : linePath(points);
  // The soft area under the line — the app's BarAreaData wash at 0.12 alpha.
  const area = `${line} L${points[points.length - 1].x.toFixed(1)},${height - pad} L${points[0].x.toFixed(1)},${height - pad} Z`;
  // The tooltip hugs the point but never leaves the card: clamped away from
  // the edges, and flipped under the point when the point itself is high.
  const tipX =
    hover == null ? 0 : Math.min(Math.max((points[hover].x / width) * 100, 8), 92);
  const tipBelow = hover != null && points[hover].y < height * 0.3;

  return (
    <div className="chart-wrap">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={ariaLabel}
        style={{ width: '100%', height: 'auto', display: 'block' }}
      >
        <path d={area} fill="var(--accent)" fillOpacity={0.12} />
        <path
          d={line}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {children}
        {/* The crosshair: a faint dashed drop from the hovered point to the
            baseline, so the reading lines up under the tooltip. */}
        {hover != null ? (
          <line
            x1={points[hover].x}
            x2={points[hover].x}
            y1={pad}
            y2={height - pad}
            stroke="var(--border-strong)"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
        ) : null}
        {points.map((p, i) => (
          <g key={i}>
            <circle
              cx={p.x}
              cy={p.y}
              r={hover === i ? dotR + 1.5 : dotR}
              fill="var(--accent)"
              stroke={hover === i ? 'var(--surface)' : 'none'}
              strokeWidth={hover === i ? 1.5 : 0}
            />
            <circle
              cx={p.x}
              cy={p.y}
              r={hitR}
              fill="transparent"
              style={{ cursor: 'pointer' }}
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover(null)}
            />
          </g>
        ))}
      </svg>
      {hover != null ? (
        <div
          className={`chart-tip${tipBelow ? ' is-below' : ''}`}
          style={{ left: `${tipX}%`, top: `${(points[hover].y / height) * 100}%` }}
        >
          {tooltip(hover)}
        </div>
      ) : null}
    </div>
  );
}
