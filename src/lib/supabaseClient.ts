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
      detectSessionInUrl: false,
    },
  });
}