import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseCredentials {
  url: string;
  anonKey: string;
  email: string;
}

const CRED_KEY = 'calstrack-web.supabase';

/**
 * The project URL, anon key and account email persist in localStorage so a
 * returning visitor lands straight on their (still valid) Supabase session.
 * The password is never stored — supabase-js keeps its own refresh token in
 * localStorage, which is what makes re-opening the app seamless.
 */
export function loadCredentials(): SupabaseCredentials | null {
  try {
    const raw = localStorage.getItem(CRED_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SupabaseCredentials>;
    if (!parsed.url || !parsed.anonKey) return null;
    return { url: parsed.url, anonKey: parsed.anonKey, email: parsed.email ?? '' };
  } catch {
    return null;
  }
}

export function saveCredentials(c: SupabaseCredentials): void {
  localStorage.setItem(CRED_KEY, JSON.stringify(c));
}

export function clearCredentials(): void {
  localStorage.removeItem(CRED_KEY);
}

export function makeClient(c: SupabaseCredentials): SupabaseClient {
  return createClient(c.url, c.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      // Confirmation links come back into the app as `?code=…` (the PKCE
      // flow supabase-js uses) or `#access_token=…`; the client exchanges
      // them for a session on boot — that is what activates a freshly
      // confirmed account.
      detectSessionInUrl: true,
    },
  });
}

/**
 * Where confirmation emails should send the user back: the app's own
 * address, which works for the deployment and for `npm run dev` alike. The
 * URL must be listed under Supabase → Authentication → URL Configuration →
 * Redirect URLs, or Supabase falls back to the project's site URL.
 */
export function appRedirectUrl(): string {
  return window.location.origin + window.location.pathname;
}

export type AuthCallback =
  | { kind: 'error'; message: string }
  | { kind: 'pkce' }
  | { kind: 'implicit' }
  | null;

/**
 * What an email-link callback left in the URL. A rejected link (expired,
 * already used, …) carries `error`/`error_description` in the query or the
 * fragment; a live confirmation link arrives as `?code=…` (PKCE) or
 * `#access_token=…` (implicit).
 */
export function readAuthCallback(): AuthCallback {
  const search = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const error =
    search.get('error_description') ??
    hash.get('error_description') ??
    search.get('error') ??
    hash.get('error');
  if (error) return { kind: 'error', message: error };
  if (search.has('code')) return { kind: 'pkce' };
  if (hash.has('access_token')) return { kind: 'implicit' };
  return null;
}

/** Strip callback params so a reload does not retry them. */
export function clearAuthCallbackParams(): void {
  const url = new URL(window.location.href);
  for (const param of [
    'code',
    'error',
    'error_code',
    'error_description',
    'sb_flow_id',
  ]) {
    url.searchParams.delete(param);
  }
  // A fragment-less replacement URL also drops `#access_token=…`.
  window.history.replaceState(window.history.state, '', url.pathname + url.search);
}
