import { useState } from 'react';

/**
 * Accent colours, mirroring the Flutter app's accent picker
 * (core/styles/accent_colors.dart + app_palette.dart). One seed colour drives
 * both the light and the dark theme; the neutral canvas/surfaces never change.
 *
 * The colour math below is a port of the app's: `readableOn` picks white, a
 * warm dark ink, or pure black for content on the accent (whichever clears
 * WCAG AA); `--accent-strong` is nudged toward black/white until it clears AA
 * as text on the soft tint it usually sits on — which clears the bare
 * surface too; `--accent-soft` tints the surface with the seed.
 */

export interface AccentPreset {
  name: string;
  hex: string;
}

/** The same sixteen presets the app offers, in the same order. */
export const ACCENT_PRESETS: AccentPreset[] = [
  { name: 'Red', hex: '#E53935' },
  { name: 'Coral', hex: '#FF6F61' },
  { name: 'Orange', hex: '#FB8C00' },
  { name: 'Amber', hex: '#FFB300' },
  { name: 'Yellow', hex: '#FDD835' },
  { name: 'Chartreuse', hex: '#C0CA33' },
  { name: 'Lime', hex: '#7CB342' },
  { name: 'Green', hex: '#43A047' },
  { name: 'Teal', hex: '#00897B' },
  { name: 'Cyan', hex: '#00ACC1' },
  { name: 'Sky', hex: '#039BE5' },
  { name: 'Blue', hex: '#1E88E5' },
  { name: 'Indigo', hex: '#3949AB' },
  { name: 'Violet', hex: '#8E24AA' },
  { name: 'Magenta', hex: '#D81B60' },
  { name: 'Pink', hex: '#EC407A' },
];

/** The app's static brand greens, used until the user picks an accent. */
export const DEFAULT_ACCENT_LIGHT = '#0E7A4D';
export const DEFAULT_ACCENT_DARK = '#34D08A';

/**
 * The flame from `FlameIcon` (components/icons.tsx), drawn in the header's
 * brand mark and used for the tab icon — keep the two in sync.
 */
const FAVICON_FLAME_PATH =
  'M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z';

const STORAGE_KEY = 'calstrack.accent';

// Surfaces the accent variants are derived against. The light surface is the
// app's; the dark one is the web app's cool-neutral stand-in (see styles.css).
const LIGHT_SURFACE: RGB = [255, 255, 255];
const DARK_SURFACE: RGB = [0x1e, 0x21, 0x28];

type RGB = [number, number, number];

const WHITE: RGB = [255, 255, 255];
const BLACK: RGB = [0, 0, 0];
const DARK_INK: RGB = [0x20, 0x20, 0x1c];

function hexToRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex([r, g, b]: RGB): string {
  return (
    '#' +
    [r, g, b]
      .map((c) => Math.round(c).toString(16).padStart(2, '0'))
      .join('')
  );
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

/** WCAG 2.x relative luminance. */
function luminance([r, g, b]: RGB): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

/** WCAG 2.x contrast ratio between two opaque colours. */
function contrast(a: RGB, b: RGB): number {
  const la = luminance(a);
  const lb = luminance(b);
  return la > lb ? (la + 0.05) / (lb + 0.05) : (lb + 0.05) / (la + 0.05);
}

/**
 * Port of AppPalette.readableOn: white or the warm dark ink, whichever reads
 * better on [background]; if neither reaches AA (4.5:1), black steps in —
 * white or black always clears at least 4.58:1.
 */
function readableOn(background: RGB): RGB {
  const cw = contrast(WHITE, background);
  const ci = contrast(DARK_INK, background);
  if (Math.max(cw, ci) >= 4.5) return cw >= ci ? WHITE : DARK_INK;
  return cw >= contrast(BLACK, background) ? WHITE : BLACK;
}

/** Nudge [seed] toward [toward] until it clears `min` contrast on `bg`. */
function ensureContrast(seed: RGB, bg: RGB, toward: RGB, min: number): RGB {
  if (contrast(seed, bg) >= min) return seed;
  for (let t = 0.04; t <= 1.001; t += 0.04) {
    const next = mix(seed, toward, t);
    if (contrast(next, bg) >= min) return next;
  }
  return toward;
}

function isDark(): boolean {
  return document.documentElement.dataset.theme === 'dark';
}

function storedAccent(): string | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v != null && /^#[0-9a-fA-F]{6}$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

/** The saved accent, or null when the app's brand green applies. */
export function currentAccent(): string | null {
  return storedAccent();
}

/** The accent in effect right now (saved choice or the mode's brand green). */
export function effectiveAccent(): string {
  return storedAccent() ?? (isDark() ? DEFAULT_ACCENT_DARK : DEFAULT_ACCENT_LIGHT);
}

/** Text colour that reads on [hex] (for check marks drawn on swatches). */
export function onColorFor(hex: string): string {
  return rgbToHex(readableOn(hexToRgb(hex)));
}

/**
 * (Re)derive every accent-driven CSS variable from the saved choice and the
 * current theme. Called on boot (inline script in index.html), on theme
 * change, and whenever the picker commits a choice.
 */
export function applyAccent(): void {
  const dark = isDark();
  const seed = hexToRgb(effectiveAccent());
  const surface = dark ? DARK_SURFACE : LIGHT_SURFACE;

  // The tint surfaces with the seed — surface pushed 13%/18% of the way
  // toward it, matching the CSS fallbacks. (Mixing the other way round would
  // leave an 87%-seed block with no headroom for text on top.)
  const softMix = mix(surface, seed, dark ? 0.18 : 0.13);
  const soft = rgbToHex(softMix);
  // Strong is the text colour that sits on the soft tint as often as on the
  // bare surface, so it is nudged against the tint — the background it is
  // actually read on. Clearing 4.5:1 there clears it on the bare surface
  // too: the tint is the darker (light) or lighter (dark) of the pair, i.e.
  // the binding background in both themes.
  const strong = rgbToHex(
    ensureContrast(seed, softMix, dark ? WHITE : BLACK, 4.5),
  );
  const hover = rgbToHex(mix(seed, dark ? WHITE : BLACK, dark ? 0.14 : 0.08));
  const ring = `rgba(${seed[0]}, ${seed[1]}, ${seed[2]}, ${dark ? 0.3 : 0.22})`;

  const s = document.documentElement.style;
  s.setProperty('--accent', rgbToHex(seed));
  s.setProperty('--on-accent', rgbToHex(readableOn(seed)));
  s.setProperty('--accent-soft', soft);
  s.setProperty('--accent-strong', strong);
  s.setProperty('--accent-hover', hover);
  s.setProperty('--accent-ring', ring);

  applyFavicon(soft, strong);
}

/**
 * Point the tab icon at the header's flame badge, tinted with the same
 * soft/strong pair as the brand mark. A static file can't follow the picker,
 * so the href is rewritten (as a data URI) on boot and on every accent/theme
 * change via `applyAccent`.
 */
function applyFavicon(soft: string, strong: string): void {
  const link = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
  if (!link) return;
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
    `<rect width="24" height="24" rx="7" fill="${soft}"/>` +
    '<g transform="translate(12 12.5) scale(.8) translate(-12 -12.5)">' +
    `<path d="${FAVICON_FLAME_PATH}" fill="none" stroke="${strong}"` +
    ' stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</g></svg>';
  link.type = 'image/svg+xml';
  link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/**
 * Current accent choice plus a setter. `null` restores the app's brand green,
 * which differs per theme (like the Flutter app's default palette).
 */
export function useAccent(): {
  accent: string | null;
  setAccent: (hex: string | null) => void;
} {
  const [accent, setAccentState] = useState<string | null>(storedAccent);

  const setAccent = (hex: string | null) => {
    try {
      if (hex == null) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, hex);
    } catch {
      // Storage can be unavailable (private mode); the change still applies.
    }
    setAccentState(hex);
    applyAccent();
  };

  return { accent, setAccent };
}