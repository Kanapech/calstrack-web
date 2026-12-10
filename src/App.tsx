import { useState } from 'react';
import { StoreProvider, useStore } from './state/store';
import { LoginView } from './components/LoginView';
import { Banner, Spinner, ThemeToggle } from './components/ui';
import { AccentPicker } from './components/AccentPicker';
import { ExportDialog } from './components/ExportDialog';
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
  // The export dialog: one CSV per dataset, opened from the topbar.
  const [exporting, setExporting] = useState(false);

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
            {pendingWrites > 0 ? (
              <span
                className="live-badge pending"
                title="Changes made offline are waiting to sync — they send automatically when the connection is back"
              >
                {pendingWrites} pending
              </span>
            ) : null}
            {userEmail ? <span>{userEmail}</span> : null}
            {lastSyncedAt && !error ? (
              <span>Synced {lastSyncedAt.toLocaleTimeString()}</span>
            ) : null}
            <ThemeToggle />
            <AccentPicker />
            <button
              className="btn btn-sm"
              onClick={() => setExporting(true)}
              title="Download your log as CSV"
            >
              Export
            </button>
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
          <DiaryPage />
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
      {exporting ? (
        <ExportDialog onClose={() => setExporting(false)} />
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