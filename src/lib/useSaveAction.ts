import { useCallback, useState } from 'react';
import { messageOf } from './errors';

/**
 * The editors' and pages' write plumbing in one place: a busy flag for the
 * button, an error string for the banner, and a `run` that wraps any store
 * write (save or delete) in the try/catch/finally every editor repeats.
 * Validation errors are set directly with `setError` before `run` is called;
 * anything `run` catches lands in `error` as its message.
 */
export function useSaveAction(): {
  busy: boolean;
  error: string | null;
  setError: (message: string | null) => void;
  run: (fn: () => Promise<void>) => Promise<void>;
} {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }, []);

  return { busy, error, setError, run };
}
