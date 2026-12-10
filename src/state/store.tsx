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
   * write is asked for — the UI moves at once, and a failed RPC rolls the
   * row back. */
  push(kind: EntityKind, id: string, payload: unknown): Promise<void>;
  /** Push a delete as a tombstone, dropping the row locally at once; a
   * failed RPC brings it back. */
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

  /** The store's optimistic write, shared by push and remove: mirror the row
   *  locally the moment the write is asked for — the UI moves at once — then
   *  let the RPC confirm underneath, rolling the row back to where it was if
   *  the write fails and rethrowing for the caller to surface. `deleted`
   *  drops the row instead of replacing it (a tombstone push). */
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
      try {
        await upsertRecord(
          client,
          key,
          payload,
          deleted ? new Date().toISOString() : undefined,
        );
      } catch (e) {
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
    [client],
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
      signIn,
      resendConfirmation,
      signOut,
      refresh,
      push,
      remove,
    }),
    [status, error, notice, pendingEmail, credentials, client, rows, lastSyncedAt, live, signIn, resendConfirmation, signOut, refresh, push, remove],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}