/** The message for any thrown value — the catch-sites' one-liner, shared so
 *  every error banner words a failure the same way. */
export function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
