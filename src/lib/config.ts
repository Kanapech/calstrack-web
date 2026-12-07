/**
 * The Supabase project this deployment syncs to, baked in at build time.
 *
 * Both values are public by design — the anon key is meant to be embedded in
 * client apps, and row-level security on `sync_records` scopes every read
 * and write to the signed-in user — so they live safely in this repo. The
 * login form still lets a visitor point the app at a different project;
 * these are only the pre-filled defaults.
 */
export const DEFAULT_SUPABASE_URL = 'https://dnzpeumwyimusktwzmds.supabase.co';
export const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_wpw-3njKYMdSvd0O3Cdd5A_2u7QFbX4';
