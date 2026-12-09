import { useState } from 'react';
import { StoreProvider, useStore } from './state/store';
import { LoginView } from './components/LoginView';
import { Banner, Spinner, ThemeToggle } from './components/ui';
import { AccentPicker } from './components/AccentPicker';
import { FlameIcon } from './components/icons';
import { DiaryPage } from './pages/DiaryPage';
import { TrendsPage } from './pages/TrendsPage';
import { ActivitiesPage } from './pages/ActivitiesPage';
import { WeightPage } from './pages/WeightPage';
import { GoalsPage } from './pages/GoalsPage';
import { RecipesPage } from './pages/RecipesPage';

type TabId = 'diary' | 'trends' | 'activities' | 'weight' | 'goals' | 'recipes';

const TABS: { id: TabId; label: string }[] = [
  { id: 'diary', label: 'Diary' },
  { id: 'trends', label: 'Trends' },
  { id: 'activities', label: 'Activities' },
  { id: 'weight', label: 'Weight' },
  { id: 'goals', label: 'Goals' },
  { id: 'recipes', label: 'Recipes' },
];

function NotBuiltYet({ label }: { label: string }) {
  return (
    <div className="card">
      <h3>{label}</h3>
      <p className="muted small" style={{ marginBottom: 0 }}>
        This page lands in the next increment — sign-in and the diary are
        live already.
      </p>
    </div>
  );
}

function ConnectedShell({
  tab,
  onTab,
}: {
  tab: TabId;
  onTab: (tab: TabId) => void;
}) {
  const { status, error, lastSyncedAt, refresh, signOut, userEmail, live } =
    useStore();

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <span className="brand">
            <span className="brand-mark">
              <FlameIcon />
            </span>
            CalsTrack Web
          </span>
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
            {userEmail ? <span>{userEmail}</span> : null}
            {lastSyncedAt && !error ? (
              <span>Synced {lastSyncedAt.toLocaleTimeString()}</span>
            ) : null}
            <ThemeToggle />
            <AccentPicker />
            <button
              className="btn btn-sm"
              onClick={() => void refresh()}
              disabled={status === 'loading'}
            >
              {status === 'loading' ? 'Syncing…' : 'Refresh'}
            </button>
            <button className="btn btn-sm btn-ghost" onClick={signOut}>
              Sign out
            </button>
          </span>
        </div>
        <nav className="tabs">
          {TABS.map((t) => (
            <button
              key={t.id}
              className={`tab ${tab === t.id ? 'active' : ''}`}
              onClick={() => onTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </nav>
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
        {tab === 'diary' ? (
          <DiaryPage />
        ) : tab === 'trends' ? (
          <TrendsPage />
        ) : tab === 'activities' ? (
          <ActivitiesPage />
        ) : tab === 'weight' ? (
          <WeightPage />
        ) : tab === 'goals' ? (
          <GoalsPage />
        ) : tab === 'recipes' ? (
          <RecipesPage />
        ) : (
          <NotBuiltYet label={TABS.find((t) => t.id === tab)?.label ?? ''} />
        )}
      </main>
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