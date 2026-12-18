import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ComponentType,
  type SVGProps,
} from 'react';
import { StoreProvider, useStore } from './state/store';
import { useKnownMeals } from './state/useRecords';
import { LoginView } from './components/LoginView';
import { Banner, Spinner, ThemeToggle } from './components/ui';
import { AccentPicker } from './components/AccentPicker';
import { CommandPalette, type PaletteCommand } from './components/CommandPalette';
import { ExportDialog } from './components/ExportDialog';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import {
  CalendarIcon,
  CookingPotIcon,
  DownloadIcon,
  DumbbellIcon,
  FlameIcon,
  QuestionIcon,
  RefreshIcon,
  ScaleIcon,
  SignOutIcon,
  TargetIcon,
  TrendingUpIcon,
} from './components/icons';
import { useTheme } from './lib/theme';
import { shiftDayKey } from './lib/format';
import { localDayKey, mealName, type Meal } from './lib/protocol';
import { DiaryPage } from './pages/DiaryPage';
import { TrendsPage } from './pages/TrendsPage';
import { ActivitiesPage } from './pages/ActivitiesPage';
import { WeightPage } from './pages/WeightPage';
import { GoalsPage } from './pages/GoalsPage';
import { RecipesPage } from './pages/RecipesPage';

type TabId = 'diary' | 'trends' | 'activities' | 'weight' | 'goals' | 'recipes';

const TABS: {
  id: TabId;
  label: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
}[] = [
  { id: 'diary', label: 'Diary', Icon: CalendarIcon },
  { id: 'trends', label: 'Trends', Icon: TrendingUpIcon },
  { id: 'activities', label: 'Activities', Icon: DumbbellIcon },
  { id: 'weight', label: 'Weight', Icon: ScaleIcon },
  { id: 'goals', label: 'Goals', Icon: TargetIcon },
  { id: 'recipes', label: 'Recipes', Icon: CookingPotIcon },
];

function ConnectedShell({
  tab,
  onTab,
}: {
  tab: TabId;
  onTab: (tab: TabId) => void;
}) {
  const {
    status,
    error,
    lastSyncedAt,
    refresh,
    signOut,
    userEmail,
    live,
    pendingWrites,
  } = useStore();
  // The Refresh glyph wears the store's state as its flyout label.
  const refreshLabel = status === 'loading' ? 'Syncing…' : 'Refresh';
  const knownMeals = useKnownMeals();
  const { toggle } = useTheme();
  // The export dialog: one CSV per dataset, opened from the topbar.
  const [exporting, setExporting] = useState(false);
  // The diary's day lives here so the command palette can jump it from
  // anywhere; a palette food pick rides the same way into the intake editor,
  // each request numbered so picking the same food twice still counts.
  const [day, setDay] = useState(() => localDayKey(new Date()));
  const [pick, setPick] = useState<{ meal: Meal; seq: number } | null>(null);
  const [palette, setPalette] = useState(false);
  // The keyboard-shortcuts help overlay, opened with `?`.
  const [shortcuts, setShortcuts] = useState(false);

  // Every tab switch goes through here: a pick request lives only as far as
  // the diary that consumes it, so leaving the tab clears it and coming
  // back never re-opens the editor the request already opened.
  const switchTab = useCallback(
    (t: TabId) => {
      if (t !== 'diary') setPick(null);
      onTab(t);
    },
    [onTab],
  );

  // Ctrl/⌘+K opens the quick-open from anywhere in the app.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // "?" opens the shortcuts help from anywhere — the diary's convention:
  // it sits out while the focus sits in a field, so typing is never hijacked.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key !== '?' ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.isComposing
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
      setShortcuts((o) => !o);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // The palette's commands: pages, the diary's day jumps, the shell's
  // actions, and every food the user has logged or cooked.
  const commands = useMemo<PaletteCommand[]>(() => {
    const gotoDay = (key: string) => {
      setDay(key);
      switchTab('diary');
    };
    const pages: PaletteCommand[] = TABS.map((t) => ({
      id: `page-${t.id}`,
      label: t.label,
      group: 'Pages',
      run: () => switchTab(t.id),
    }));
    const todayKey = localDayKey(new Date());
    const diary: PaletteCommand[] = [
      {
        id: 'day-today',
        label: 'Go to today',
        group: 'Diary',
        run: () => gotoDay(todayKey),
      },
      {
        id: 'day-yesterday',
        label: 'Go to yesterday',
        group: 'Diary',
        run: () => gotoDay(shiftDayKey(todayKey, -1)),
      },
    ];
    const actions: PaletteCommand[] = [
      {
        id: 'refresh',
        label: 'Refresh sync',
        group: 'Actions',
        run: () => void refresh(),
      },
      {
        id: 'theme',
        label: 'Toggle light / dark mode',
        group: 'Actions',
        run: () => toggle(),
      },
      {
        id: 'export',
        label: 'Export CSV',
        group: 'Actions',
        run: () => setExporting(true),
      },
      {
        id: 'sign-out',
        label: 'Sign out',
        group: 'Actions',
        run: () => signOut(),
      },
    ];
    const foods: PaletteCommand[] = knownMeals.map((meal, i) => ({
      id: `food-${i}`,
      label: mealName(meal),
      hint: meal.brands ?? undefined,
      group: 'Foods',
      run: () => {
        setPick((p) => ({ meal, seq: (p?.seq ?? 0) + 1 }));
        switchTab('diary');
      },
    }));
    return [...pages, ...diary, ...actions, ...foods];
  }, [knownMeals, switchTab, refresh, signOut, toggle]);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <span className="brand">
            <span className="brand-mark">
              <FlameIcon />
            </span>
            <span className="brand-name">CalsTrack Web</span>
          </span>
          {/* The pills ride the brand's row, on the window's centre line:
              brand and status grow around them — the header is one
              horizontal line. Each pill is a glyph; its label slides out
              beneath on hover or focus, the same flyout the action
              buttons wear. */}
          <nav className="tabs">
            {TABS.map((t) => (
              <button
                key={t.id}
                className={`tab btn-flyout ${tab === t.id ? 'active' : ''}`}
                onClick={() => switchTab(t.id)}
                data-label={t.label}
                aria-label={t.label}
                aria-current={tab === t.id ? 'page' : undefined}
              >
                <t.Icon />
              </button>
            ))}
          </nav>
          <span className="topbar-status">
            <span
              className={`live-badge ${live ? 'on' : ''}`}
              title={
                live
                  ? 'Realtime connected — changes sync live'
                  : 'Realtime disconnected — use Refresh'
              }
            >
              {live ? 'Live' : 'Offline'}
            </span>
            {pendingWrites > 0 ? (
              <span
                className="live-badge pending"
                title="Changes made offline are waiting to sync — they send automatically when the connection is back"
              >
                {pendingWrites} pending
              </span>
            ) : null}
            {userEmail ? (
              <span className="topbar-status-text">{userEmail}</span>
            ) : null}
            {lastSyncedAt && !error ? (
              <span className="topbar-status-text">
                Synced {lastSyncedAt.toLocaleTimeString()}
              </span>
            ) : null}
            <ThemeToggle />
            <AccentPicker />
            {/* The bar's actions as glyphs, the way ThemeToggle and the
                accent picker already are — the labels ride in the
                hover flyout, and the bar keeps its air. */}
            <button
              className="btn btn-sm btn-icon btn-flyout"
              onClick={() => setExporting(true)}
              data-label="Export CSV"
              aria-label="Export CSV"
            >
              <DownloadIcon />
            </button>
            <button
              className="btn btn-sm btn-icon btn-flyout"
              onClick={() => void refresh()}
              disabled={status === 'loading'}
              data-label={refreshLabel}
              aria-label={refreshLabel}
            >
              <RefreshIcon />
            </button>
            <button
              className="btn btn-sm btn-icon btn-flyout btn-ghost"
              onClick={signOut}
              data-label="Sign out"
              aria-label="Sign out"
            >
              <SignOutIcon />
            </button>
          </span>
        </div>
      </header>
      <main className="page">
        {error ? (
          <Banner kind="error">
            {error}{' '}
            <button className="btn btn-sm" onClick={() => void refresh()}>
              Try again
            </button>
          </Banner>
        ) : null}
        {pendingWrites > 0 ? (
          <Banner kind="info">
            {pendingWrites === 1
              ? 'One change is'
              : `${pendingWrites} changes are`}{' '}
            waiting to sync — made offline, they send automatically once the
            connection is back.
          </Banner>
        ) : null}
        {tab === 'diary' ? (
          <DiaryPage day={day} onDay={setDay} pick={pick} />
        ) : tab === 'trends' ? (
          <TrendsPage />
        ) : tab === 'activities' ? (
          <ActivitiesPage />
        ) : tab === 'weight' ? (
          <WeightPage />
        ) : tab === 'goals' ? (
          <GoalsPage />
        ) : (
          <RecipesPage />
        )}
      </main>
      {/* Phone navigation: the same six pages as the topbar's pills, as a
          fixed bar along the bottom — the phone app's habit. It lives only
          at the narrow breakpoint (see .bottom-nav in styles.css); above it
          the topbar's pills carry the nav and this bar is display:none. */}
      <nav className="bottom-nav" aria-label="Pages">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`bottom-tab${tab === t.id ? ' active' : ''}`}
            onClick={() => switchTab(t.id)}
            aria-current={tab === t.id ? 'page' : undefined}
          >
            <t.Icon />
            <span className="bottom-tab-label">{t.label}</span>
          </button>
        ))}
      </nav>
      {/* The shortcuts help as a floating glyph, pinned to the bottom-right
          corner — the `?` key's twin for pointer users. It lifts above the
          phone nav on narrow screens (see .help-fab in styles.css). */}
      <button
        type="button"
        className="help-fab"
        onClick={() => setShortcuts(true)}
        aria-label="Keyboard shortcuts"
        title="Keyboard shortcuts (?)"
      >
        <QuestionIcon width={18} height={18} />
      </button>
      {exporting ? (
        <ExportDialog onClose={() => setExporting(false)} />
      ) : null}
      {palette ? (
        <CommandPalette
          commands={commands}
          onClose={() => setPalette(false)}
        />
      ) : null}
      {shortcuts ? (
        <ShortcutsDialog onClose={() => setShortcuts(false)} />
      ) : null}
    </div>
  );
}

function AppInner() {
  const { status } = useStore();
  const [tab, setTab] = useState<TabId>('diary');

  if (status === 'booting' || status === 'loading') {
    return (
      <div className="shell" style={{ justifyContent: 'center' }}>
        <Spinner />
      </div>
    );
  }
  if (status === 'signed-out') return <LoginView />;
  return <ConnectedShell tab={tab} onTab={setTab} />;
}

export default function App() {
  return (
    <StoreProvider>
      <AppInner />
    </StoreProvider>
  );
}