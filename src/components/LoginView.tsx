import { useState, type FormEvent } from 'react';
import { useStore } from '../state/store';
import { DEFAULT_SUPABASE_ANON_KEY, DEFAULT_SUPABASE_URL } from '../lib/config';
import { loadCredentials } from '../lib/supabaseClient';
import { Banner, Field, ThemeToggle } from './ui';
import { AccentPicker } from './AccentPicker';
import { FlameIcon } from './icons';

/**
 * Sign-in form. The project URL, anon key and email may already be filled
 * from a previous visit, or pre-filled with the deployment's baked-in
 * defaults; the password is always typed fresh (it is never stored —
 * supabase-js keeps its own refresh token instead).
 */
export function LoginView() {
  const { signIn, error } = useStore();
  const saved = loadCredentials();
  const [url, setUrl] = useState(saved?.url ?? DEFAULT_SUPABASE_URL);
  const [anonKey, setAnonKey] = useState(
    saved?.anonKey ?? DEFAULT_SUPABASE_ANON_KEY,
  );
  const [email, setEmail] = useState(saved?.email ?? '');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    await signIn(url.trim(), anonKey.trim(), email.trim(), password);
    setSubmitting(false);
    setPassword('');
  }

  return (
    <div className="center-page">
      <div className="corner-controls">
        <ThemeToggle />
        <AccentPicker />
      </div>
      <div className="card login-card">
        <div className="login-brand">
          <span className="brand-mark">
            <FlameIcon width={20} height={20} />
          </span>
          <h2>CalsTrack Web</h2>
        </div>
        <p className="muted small login-intro">
          Sign in with your CalsTrack account. The project is pre-filled — you
          only need email and password.
        </p>
        {error ? <Banner kind="error">{error}</Banner> : null}
        <form onSubmit={(e) => void onSubmit(e)}>
          <Field label="Project URL" hint="e.g. https://abcdefg.supabase.co">
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://…supabase.co"
              required
            />
          </Field>
          <Field label="Anon key" hint="Dashboard → Settings → API → anon public key">
            <input
              type="text"
              value={anonKey}
              onChange={(e) => setAnonKey(e.target.value)}
              placeholder="eyJ…"
              required
            />
          </Field>
          <Field label="Email">
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="username"
              required
            />
          </Field>
          <Field label="Password">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </Field>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={submitting}
            style={{ width: '100%' }}
          >
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="muted small" style={{ marginBottom: 0 }}>
          The account must exist in your Supabase project (Authentication →
          Users) and the <code>sync_records</code> table must be set up — see
          the README.
        </p>
      </div>
    </div>
  );
}