import { useMemo } from 'react';
import { StoreProvider, useStore } from './state/store';
import { LoginView } from './components/LoginView';
import { Banner, Spinner } from './components/ui';
import { ENTITY_KINDS, parseRecordKey } from './lib/protocol';

/**
 * Standalone "connected" view for this increment: proves the credentials,
 * the RLS policies and the table all work by listing what is in the sync
 * vault. The diary/activities/weight/recipes pages replace it next.
 */
function ConnectedSummary() {
  const { rows, lastSyncedAt, error, refresh, signOut, userEmail } =
    useStore();

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const kind of ENTITY_KINDS) c[kind] = 0;
    for (const row of rows) {
      const kind = parseRecordKey(row.record_key)?.kind;
      if (kind) c[kind] += 1;
    }
    return c;
  }, [rows]);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <span className="brand">CalsTrack Web</span>
          <span className="topbar-status">
            {lastSyncedAt ? (
              <span>Synced {lastSyncedAt.toLocaleTimeString()}</span>
            ) : null}
            <button
              className="btn btn-sm"
              onClick={() => void refresh()}
              title="Pull all records again"
            >
              Refresh
            </button>
            <button className="btn btn-sm btn-ghost" onClick={signOut}>
              Sign out
            </button>
          </span>
        </div>
      </header>
      <main className="page" style={{ maxWidth: 560 }}>
        {error ? (
          <Banner kind="error">
            {error}{' '}
            <button className="btn btn-sm" onClick={() => void refresh()}>
              Try again
            </button>
          </Banner>
        ) : null}
        <div className="card">
          <h3>Connected{userEmail ? ` as ${userEmail}` : ''}</h3>
          <p className="muted small">Records in your sync vault:</p>
          {ENTITY_KINDS.map((kind) => (
            <div className="row-item" key={kind}>
              <span className="row-main row-title" style={{ textTransform: 'capitalize' }}>
                {kind === 'weight' ? 'weight log entries' : `${kind}s`}
              </span>
              <span className="row-value">{counts[kind]}</span>
            </div>
          ))}
          <p className="muted small" style={{ marginBottom: 0 }}>
            Diary, activities, weight and recipe pages land in the next
            increments.
          </p>
        </div>
      </main>
    </div>
  );
}

function AppInner() {
  const { status } = useStore();
  if (status === 'booting' || status === 'loading') {
    return (
      <div className="shell" style={{ justifyContent: 'center' }}>
        <Spinner />
      </div>
    );
  }
  if (status === 'signed-out') return <LoginView />;
  return <ConnectedSummary />;
}

export default function App() {
  return (
    <StoreProvider>
      <AppInner />
    </StoreProvider>
  );
}