import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAllRecords, upsertRecord } from '../lib/api';
import {
  clearCredentials,
  loadCredentials,
  makeClient,
  saveCredentials,
  type SupabaseCredentials,
} from '../lib/supabaseClient';
import { recordKey, type EntityKind, type SyncRow } from '../lib/protocol';

export type StoreStatus =
  | 'booting'
  | 'signed-out'
  | 'loading'
  | 'ready'
  | 'error';

interface StoreValue {
  status: StoreStatus;
  error: string | null;
  userEmail: string | null;
  /** Live rows only — tombstones are stripped on the way in. */
  rows: SyncRow[];
  lastSyncedAt: Date | null;
  signIn(
    url: string,
    anonKey: string,
    email: string,
    password: string,
  ): Promise<void>;
  signOut(): void;
  refresh(): Promise<void>;
  /** Push one record through the RPC and mirror it locally. */
  push(kind: EntityKind, id: string, payload: unknown): Promise<void>;
  /** Push a delete as a tombstone and drop the row locally. */
  remove(kind: EntityKind, id: string, payload: unknown): Promise<void>;
}

const StoreContext = createContext<StoreValue | null>(null);

export function useStore(): StoreValue {
  const value = useContext(StoreContext);
  if (!value) throw new Error('useStore outside StoreProvider');
  return value;
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function StoreProvider({ children }: { children: ReactNode }) {
  // No stored credentials means there is nothing to restore: start signed
  // out instead of flashing the boot spinner first.
  const [status, setStatus] = useState<StoreStatus>(() =>
    loadCredentials() ? 'booting' : 'signed-out',
  );
  const [error, setError] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<SupabaseCredentials | null>(
    null,
  );
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [rows, setRows] = useState<SyncRow[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const bootRef = useRef(false);

  const load = useCallback(async (c: SupabaseClient, background = false) => {
    setError(null);
    if (!background) setStatus('loading');
    try {
      const fetched = await fetchAllRecords(c);
      setRows(fetched.filter((r) => r.deleted_at == null));
      setLastSyncedAt(new Date());
      setStatus('ready');
    } catch (e) {
      setError(messageOf(e));
      // A failed background refresh keeps the page up with the stale rows
      // and the error banner; only a failed first load blocks the app.
      setStatus((prev) => (background && prev === 'ready' ? 'ready' : 'error'));
    }
  }, []);

  // Boot: restore stored credentials and their Supabase session. The
  // password is never stored, so a dead session drops to the sign-in form
  // with URL/key/email prefilled.
  useEffect(() => {
    if (bootRef.current) return;
    bootRef.current = true;
    const creds = loadCredentials();
    if (!creds) return; // status already started as 'signed-out'
    const c = makeClient(creds);
    void c.auth.getSession().then(({ data, error: sessionError }) => {
      setCredentials(creds);
      setClient(c);
      if (sessionError || !data.session) {
        setStatus('signed-out');
        return;
      }
      void load(c);
    });
  }, [load]);

  const signIn = useCallback(
    async (
      url: string,
      anonKey: string,
      email: string,
      password: string,
    ) => {
      setError(null);
      try {
        // Reuse the client when URL and key are unchanged (e.g. a re-login
        // after an expired session); otherwise build a fresh one.
        let c = client;
        if (
          !c ||
          credentials?.url !== url ||
          credentials?.anonKey !== anonKey
        ) {
          c = makeClient({ url, anonKey, email });
          setClient(c);
        }
        const { error: authError } = await c.auth.signInWithPassword({
          email,
          password,
        });
        if (authError) throw new Error(authError.message);
        saveCredentials({ url, anonKey, email });
        setCredentials({ url, anonKey, email });
        await load(c);
      } catch (e) {
        setError(messageOf(e));
      }
    },
    [client, credentials, load],
  );

  const signOut = useCallback(() => {
    void client?.auth.signOut();
    clearCredentials();
    setClient(null);
    setCredentials(null);
    setRows([]);
    setLastSyncedAt(null);
    setError(null);
    setStatus('signed-out');
  }, [client]);

  const refresh = useCallback(async () => {
    if (!client) return;
    await load(client, true);
  }, [client, load]);

  const push = useCallback(
    async (kind: EntityKind, id: string, payload: unknown) => {
      if (!client) throw new Error('Not signed in.');
      const key = recordKey(kind, id);
      await upsertRecord(client, key, payload);
      setRows((prev) => [
        ...prev.filter((r) => r.record_key !== key),
        {
          record_key: key,
          payload,
          updated_at: new Date().toISOString(),
          deleted_at: null,
        },
      ]);
    },
    [client],
  );

  const remove = useCallback(
    async (kind: EntityKind, id: string, payload: unknown) => {
      if (!client) throw new Error('Not signed in.');
      const key = recordKey(kind, id);
      await upsertRecord(client, key, payload, new Date().toISOString());
      setRows((prev) => prev.filter((r) => r.record_key !== key));
    },
    [client],
  );

  const value = useMemo<StoreValue>(
    () => ({
      status,
      error,
      userEmail: credentials?.email ?? null,
      rows,
      lastSyncedAt,
      signIn,
      signOut,
      refresh,
      push,
      remove,
    }),
    [status, error, credentials, rows, lastSyncedAt, signIn, signOut, refresh, push, remove],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}