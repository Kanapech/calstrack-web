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
  appRedirectUrl,
  clearAuthCallbackParams,
  clearCredentials,
  loadCredentials,
  makeClient,
  readAuthCallback,
  saveCredentials,
  type SupabaseCredentials,
} from '../lib/supabaseClient';
import { DEFAULT_SUPABASE_ANON_KEY, DEFAULT_SUPABASE_URL } from '../lib/config';
import { messageOf } from '../lib/errors';
import { recordKey, type EntityKind, type SyncRow } from '../lib/protocol';
import {
  accountKeyOf,
  applyPending,
  isNetworkError,
  loadQueue,
  saveQueue,
  upsertWrite,
  type PendingWrite,
} from '../lib/writeQueue';

export type StoreStatus =
  | 'booting'
  | 'signed-out'
  | 'loading'
  | 'ready'
  | 'error';

interface StoreValue {
  status: StoreStatus;
  error: string | null;
  /** Informational message — e.g. a confirmation email is on its way. */
  notice: string | null;
  /** Email of an account still waiting for its confirmation link. */
  pendingEmail: string | null;
  userEmail: string | null;
  /** The signed-in project's client, or null while signed out. Remote food
   * search calls RPCs through it, like the phone app does. */
  client: SupabaseClient | null;
  /** Live rows only — tombstones are stripped on the way in. */
  rows: SyncRow[];
  lastSyncedAt: Date | null;
  /** True while the realtime channel is subscribed. */
  live: boolean;
  /** Writes made while offline (or dropped on a network failure) that are
   *  still waiting to reach the server — the topbar's pending badge. */
  pendingWrites: number;
  signIn(
    url: string,
    anonKey: string,
    email: string,
    password: string,
  ): Promise<void>;
  /** Send a fresh confirmation link for the pending account. */
  resendConfirmation(): Promise<void>;
  signOut(): void;
  refresh(): Promise<void>;
  /** Push one record through the RPC, mirroring it locally as soon as the
   * write is asked for — the UI moves at once, a failed RPC rolls the row
   * back, and a write made offline queues instead of failing. */
  push(kind: EntityKind, id: string, payload: unknown): Promise<void>;
  /** Push a delete as a tombstone, dropping the row locally at once; a
   * failed RPC brings it back, an offline one queues the tombstone. */
  remove(kind: EntityKind, id: string, payload: unknown): Promise<void>;
}

const StoreContext = createContext<StoreValue | null>(null);

export function useStore(): StoreValue {
  const value = useContext(StoreContext);
  if (!value) throw new Error('useStore outside StoreProvider');
  return value;
}

/** Friendlier wording for the sign-up failures the login fallback can hit. */
function signUpFailureMessage(e: { code?: string; message: string }): string {
  switch (e.code) {
    case 'user_already_exists':
      return 'Email or password is incorrect.';
    case 'signup_disabled':
      return 'Sign-ups are disabled in this Supabase project — the project owner has to create accounts from the dashboard.';
    case 'over_email_send_rate_limit':
      return 'Too many confirmation emails were sent — please try again in a little while.';
    case 'weak_password':
      return 'That password is too weak for a new account — please pick a stronger one.';
    default:
      return e.message;
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  // No stored credentials means there is nothing to restore: start signed
  // out instead of flashing the boot spinner first. A live email-link
  // callback in the URL counts as something to restore, even on a fresh
  // browser; a rejected one (kind 'error') is not worth booting for.
  const [status, setStatus] = useState<StoreStatus>(() => {
    const callback = readAuthCallback();
    return loadCredentials() || (callback && callback.kind !== 'error')
      ? 'booting'
      : 'signed-out';
  });
  const [error, setError] = useState<string | null>(() => {
    // A rejected email link (expired, already used, …) says why right in
    // the URL — surface it on the first paint.
    const callback = readAuthCallback();
    return callback?.kind === 'error' ? callback.message : null;
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<SupabaseCredentials | null>(
    null,
  );
  const [client, setClient] = useState<SupabaseClient | null>(null);
  const [rows, setRows] = useState<SyncRow[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [live, setLive] = useState(false);
  const bootRef = useRef(false);
  // The rows as of the last commit — what an optimistic write rolls back to
  // if its RPC fails. Kept one commit behind on purpose: reads happen from
  // event handlers, by which time the effect below has caught up.
  const rowsRef = useRef<SyncRow[]>([]);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);
  // The offline queue: the signed-in account's unsent writes, mirrored in
  // localStorage, plus the count the topbar badge shows. `flushingRef`
  // keeps two flush passes (the online event and a retry) from sending the
  // same write twice.
  const queueRef = useRef<PendingWrite[]>([]);
  const [pendingWrites, setPendingWrites] = useState(0);
  const flushingRef = useRef(false);

  const load = useCallback(async (c: SupabaseClient, background = false) => {
    setError(null);
    if (!background) setStatus('loading');
    try {
      const fetched = await fetchAllRecords(c);
      const fresh = fetched.filter((r) => r.deleted_at == null);
      // A pull must not wipe edits the server has never seen: whatever is
      // queued re-applies over the fetched rows, exactly as the optimistic
      // write left them locally.
      setRows(
        queueRef.current.length > 0
          ? applyPending(fresh, queueRef.current)
          : fresh,
      );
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
  // with URL/key/email prefilled. A confirmation link clicking back into
  // the app is handled here too: the client picks the code up from the URL
  // (its PKCE verifier sits in localStorage from the sign-up) and the
  // session it yields is what activates the new account.
  useEffect(() => {
    if (bootRef.current) return;
    bootRef.current = true;
    const callback = readAuthCallback();
    // Only a live link (PKCE or implicit) is worth booting for; a rejected
    // one is already surfaced via the initial error state.
    const link = callback && callback.kind !== 'error' ? callback : null;
    if (callback?.kind === 'error') {
      // Get the URL clean. A stored session, if there is one, still
      // restores as usual.
      clearAuthCallbackParams();
      if (!loadCredentials()) return; // already signed out — nothing to do
    }
    const creds = loadCredentials();
    if (!creds && !link) return; // status already started as 'signed-out'
    // A confirmation link opened on a browser that never signed up has no
    // stored credentials; the deployment's baked-in defaults are the only
    // project it can be assumed to belong to.
    const effective: SupabaseCredentials =
      creds ?? {
        url: DEFAULT_SUPABASE_URL,
        anonKey: DEFAULT_SUPABASE_ANON_KEY,
        email: '',
      };
    const c = makeClient(effective);
    void c.auth.getSession().then(({ data, error: sessionError }) => {
      if (link && !data.session) {
        // The link could not be completed here — most often it was opened
        // on a different device than the one sign-up started on, so the
        // PKCE verifier it needs is missing. Drop it and explain.
        clearAuthCallbackParams();
        setStatus('signed-out');
        setError(
          'That confirmation link could not be completed on this device. Open it in the browser you signed up in, or sign in again to get a fresh link.',
        );
        return;
      }
      const restored: SupabaseCredentials = creds ?? {
        url: effective.url,
        anonKey: effective.anonKey,
        email: data.session?.user.email ?? '',
      };
      setCredentials(restored);
      setClient(c);
      if (sessionError || !data.session) {
        setStatus('signed-out');
        return;
      }
      if (link) {
        // The link has been consumed — take it out of the URL so a reload
        // does not retry an already-used code.
        clearAuthCallbackParams();
      }
      if (link && !creds) {
        // Brand-new account, just confirmed: remember the project so the
        // next visit lands straight in.
        saveCredentials(restored);
      }
      void load(c);
    });
  }, [load]);

  // Realtime: fold server-side changes into the local row map as they
  // arrive, so the page stays live without a manual refresh. RLS filters
  // the stream to the signed-in owner's rows; events for our own writes
  // simply re-apply the same row, which is idempotent.
  useEffect(() => {
    if (!client) return;
    const channel = client
      .channel('sync-records-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'sync_records' },
        (msg) => {
          const rec = (msg.eventType === 'DELETE' ? msg.old : msg.new) as
            | Partial<SyncRow>
            | null
            | undefined;
          const key = rec?.record_key;
          if (!key) return;
          setRows((prev) => {
            const without = prev.filter((r) => r.record_key !== key);
            // Tombstones are UPDATEs with deleted_at set, not row deletes —
            // both shapes drop the row from the live view.
            if (msg.eventType === 'DELETE' || rec.deleted_at != null) {
              return without;
            }
            return [
              ...without,
              {
                record_key: key,
                payload: rec.payload,
                updated_at: rec.updated_at ?? new Date().toISOString(),
                deleted_at: rec.deleted_at ?? null,
              },
            ];
          });
        },
      )
      .subscribe((channelStatus) => {
        setLive(channelStatus === 'SUBSCRIBED');
      });
    return () => {
      setLive(false);
      void client.removeChannel(channel);
    };
  }, [client]);

  /** Persist the project + email for the next visit and pull the user's
   * rows — the password itself never is. */
  const completeSignIn = useCallback(
    async (c: SupabaseClient, url: string, anonKey: string, email: string) => {
      saveCredentials({ url, anonKey, email });
      setCredentials({ url, anonKey, email });
      setPendingEmail(null);
      await load(c);
    },
    [load],
  );

  const signIn = useCallback(
    async (
      url: string,
      anonKey: string,
      email: string,
      password: string,
    ) => {
      setError(null);
      setNotice(null);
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
        if (!authError) {
          await completeSignIn(c, url, anonKey, email);
          return;
        }
        // The account exists, but its confirmation link was never clicked.
        if (authError.code === 'email_not_confirmed') {
          setPendingEmail(email);
          setNotice(
            'This account exists but its email is not confirmed yet — send a fresh confirmation link below and open it.',
          );
          return;
        }
        // Supabase answers "wrong password" and "no such account" with the
        // same error, so ask it to create the account: a genuinely new
        // email gets a confirmation link, and the account is added to the
        // database once that link is clicked; an existing one either errors
        // or comes back as a decoy (see below).
        if (
          authError.code === 'invalid_credentials' ||
          authError.code === 'user_not_found'
        ) {
          const { data, error: signUpError } = await c.auth.signUp({
            email,
            password,
            options: { emailRedirectTo: appRedirectUrl() },
          });
          if (signUpError) {
            throw new Error(signUpFailureMessage(signUpError));
          }
          // With email confirmation on, sign-ups for accounts that already
          // exist answer with a decoy user that carries no identities —
          // Supabase's anti-enumeration tell that the password was simply
          // wrong (and that no email was sent).
          const identities = data.user?.identities;
          if (identities && identities.length === 0) {
            throw new Error('Email or password is incorrect.');
          }
          if (data.session) {
            // The project autoconfirms emails: the account is live at once.
            await completeSignIn(c, url, anonKey, email);
            return;
          }
          // Confirmation email sent (or resent for an unconfirmed account).
          saveCredentials({ url, anonKey, email });
          setCredentials({ url, anonKey, email });
          setPendingEmail(email);
          setNotice(
            `No account for ${email} yet — a confirmation link is on its way. Open it in this browser to create and activate your account.`,
          );
          return;
        }
        throw new Error(authError.message);
      } catch (e) {
        setError(messageOf(e));
      }
    },
    [client, credentials, completeSignIn],
  );

  const resendConfirmation = useCallback(async () => {
    if (!client || !pendingEmail) return;
    setError(null);
    setNotice(null);
    const { error: resendError } = await client.auth.resend({
      type: 'signup',
      email: pendingEmail,
      options: { emailRedirectTo: appRedirectUrl() },
    });
    if (resendError) setError(messageOf(resendError));
    else setNotice(`Confirmation email sent to ${pendingEmail}.`);
  }, [client, pendingEmail]);

  const signOut = useCallback(() => {
    void client?.auth.signOut();
    clearCredentials();
    setClient(null);
    setCredentials(null);
    setRows([]);
    setLastSyncedAt(null);
    setError(null);
    setNotice(null);
    setPendingEmail(null);
    setStatus('signed-out');
  }, [client]);

  const refresh = useCallback(async () => {
    if (!client) return;
    await load(client, true);
  }, [client, load]);

  /** The current account's queue bucket, or null when signed out. */
  const accountOf = useCallback(
    () =>
      credentials ? accountKeyOf(credentials.url, credentials.email) : null,
    [credentials],
  );

  /** Hold one write back for the next flush: the row stays exactly where
   *  the optimistic write put it, and the queue remembers the write. */
  const enqueue = useCallback(
    (kind: EntityKind, id: string, payload: unknown, deleted: boolean) => {
      const account = accountOf();
      if (!account) return;
      const next = upsertWrite(queueRef.current, {
        kind,
        id,
        payload,
        deleted,
        queuedAt: new Date().toISOString(),
      });
      queueRef.current = next;
      saveQueue(account, next);
      setPendingWrites(next.length);
    },
    [accountOf],
  );

  /** Send everything the queue holds, one write at a time, oldest first.
   *  A network-shaped failure stops the pass and leaves the write queued —
   *  the next online event picks it up again. A refused write surfaces its
   *  error and also stays queued, so nothing is ever dropped silently. */
  const flush = useCallback(async () => {
    if (!client || flushingRef.current) return;
    flushingRef.current = true;
    try {
      while (queueRef.current.length > 0 && navigator.onLine) {
        const account = accountOf();
        if (!account) return;
        const head = queueRef.current[0];
        try {
          await upsertRecord(
            client,
            recordKey(head.kind, head.id),
            head.payload,
            head.deleted ? new Date().toISOString() : undefined,
          );
        } catch (e) {
          if (!isNetworkError(e)) {
            setError(`A queued change could not be sent — ${messageOf(e)}`);
          }
          return;
        }
        // Drop the sent write from wherever the queue is now: a write
        // enqueued mid-flight (its own RPC failing offline) joined the
        // array while this one was in the air and must survive the pass.
        queueRef.current = queueRef.current.filter((w) => w !== head);
        saveQueue(account, queueRef.current);
        setPendingWrites(queueRef.current.length);
      }
    } finally {
      flushingRef.current = false;
    }
  }, [client, accountOf]);

  // The queue belongs to the signed-in account: load it whenever the
  // credentials change, and send whatever it holds right away — a reload
  // while offline simply waits for the next online event. The load runs a
  // tick out of the effect's synchronous pass, so its state updates land as
  // ordinary updates rather than a cascade inside the effect.
  useEffect(() => {
    void Promise.resolve().then(() => {
      if (!client || !credentials) {
        queueRef.current = [];
        setPendingWrites(0);
        return;
      }
      const writes = loadQueue(
        accountKeyOf(credentials.url, credentials.email),
      );
      queueRef.current = writes;
      setPendingWrites(writes.length);
      if (writes.length > 0) void flush();
    });
  }, [client, credentials, flush]);

  // Coming back online is the flush's trigger; writes queued in the
  // meantime join the same pass.
  useEffect(() => {
    const onOnline = () => void flush();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [flush]);

  /** The store's optimistic write, shared by push and remove: mirror the row
   *  locally the moment the write is asked for — the UI moves at once — then
   *  let the RPC confirm underneath, rolling the row back to where it was if
   *  the write fails and rethrowing for the caller to surface. An offline
   *  (or network-failed) write queues instead of failing: the row stands,
   *  waiting for the connection. `deleted` drops the row instead of
   *  replacing it (a tombstone push). */
  const writeRecord = useCallback(
    async (
      kind: EntityKind,
      id: string,
      payload: unknown,
      deleted: boolean,
    ) => {
      if (!client) throw new Error('Not signed in.');
      const key = recordKey(kind, id);
      const prevRow = rowsRef.current.find((r) => r.record_key === key) ?? null;
      setRows((prev) => {
        const without = prev.filter((r) => r.record_key !== key);
        return deleted
          ? without
          : [
              ...without,
              {
                record_key: key,
                payload,
                updated_at: new Date().toISOString(),
                deleted_at: null,
              },
            ];
      });
      // Offline there is nothing to confirm against: the queue holds the
      // write and the row stays where the optimistic write put it. No
      // error — the edit stands, waiting for the connection.
      if (!navigator.onLine) {
        enqueue(kind, id, payload, deleted);
        return;
      }
      try {
        await upsertRecord(
          client,
          key,
          payload,
          deleted ? new Date().toISOString() : undefined,
        );
      } catch (e) {
        // A network-shaped failure queues the write instead of rolling the
        // row back — the connection dropped mid-flight, not the write.
        if (isNetworkError(e)) {
          enqueue(kind, id, payload, deleted);
          return;
        }
        // Roll back only if the row is absent — a realtime event may have
        // re-inserted it meanwhile, and a second copy would duplicate it.
        setRows((prev) =>
          prevRow == null ||
          prev.some((r) => r.record_key === prevRow.record_key)
            ? prev
            : [...prev, prevRow],
        );
        throw e;
      }
    },
    [client, enqueue],
  );

  /** Push one record through the RPC, mirroring it locally as soon as the
   *  write is asked for — see writeRecord. */
  const push = useCallback(
    (kind: EntityKind, id: string, payload: unknown) =>
      writeRecord(kind, id, payload, false),
    [writeRecord],
  );

  /** Push a delete as a tombstone, dropping the row locally at once; a
   *  failed RPC brings it back. */
  const remove = useCallback(
    (kind: EntityKind, id: string, payload: unknown) =>
      writeRecord(kind, id, payload, true),
    [writeRecord],
  );

  const value = useMemo<StoreValue>(
    () => ({
      status,
      error,
      notice,
      pendingEmail,
      userEmail: credentials?.email ?? null,
      client,
      rows,
      lastSyncedAt,
      live,
      pendingWrites,
      signIn,
      resendConfirmation,
      signOut,
      refresh,
      push,
      remove,
    }),
    [status, error, notice, pendingEmail, credentials, client, rows, lastSyncedAt, live, pendingWrites, signIn, resendConfirmation, signOut, refresh, push, remove],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}