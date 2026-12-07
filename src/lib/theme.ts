import { useEffect, useState } from 'react';
import { applyAccent } from './accent';

export type Theme = 'light' | 'dark';

const STORAGE_KEY = 'calstrack.theme';

function systemTheme(): Theme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function storedTheme(): Theme | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === 'light' || v === 'dark' ? v : null;
  } catch {
    return null;
  }
}

/**
 * The bootstrap script in index.html has already set data-theme on <html>
 * before first paint, so the DOM is the source of truth here.
 */
export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  // The accent's soft/strong/hover variants depend on the mode's surface, so
  // they are re-derived here (see lib/accent.ts).
  applyAccent();
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', theme === 'dark' ? '#1B1A18' : '#F7F4EF');
  }
}

export function setTheme(theme: Theme) {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Storage can be unavailable (private mode); the toggle still works.
  }
  applyTheme(theme);
}

/**
 * Current theme plus a toggle. While no explicit choice is stored, the app
 * follows the OS preference and updates live if it changes.
 */
export function useTheme(): { theme: Theme; toggle: () => void } {
  const [theme, setThemeState] = useState<Theme>(currentTheme);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (storedTheme() != null) return; // user picked explicitly — respect it
      const next = mq.matches ? 'dark' : 'light';
      applyTheme(next);
      setThemeState(next);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const toggle = () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    setTheme(next);
    setThemeState(next);
  };

  return { theme, toggle };
}

export { systemTheme };
