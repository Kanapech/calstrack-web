import type { SupabaseClient } from '@supabase/supabase-js';
import type { SyncRow } from './protocol';

const PAGE_SIZE = 1000;

/**
 * Every one of the signed-in user's `sync_records` rows, oldest first.
 * Tombstones (deleted_at set) are included — callers decide what to do with
 * them. Paginated because PostgREST caps a single response at 1000 rows.
 */
export async function fetchAllRecords(
  client: SupabaseClient,
): Promise<SyncRow[]> {
  const rows: SyncRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await client
      .from('sync_records')
      .select('record_key, payload, updated_at, deleted_at')
      .order('updated_at', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(`Pull failed: ${error.message}`);
    const page = (data ?? []) as SyncRow[];
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return rows;
}

/**
 * One record write through the `upsert_sync_record` RPC, so the updated_at
 * clock is set server-side in exactly one place. Passing `deletedAt` pushes
 * a delete as a tombstone rather than a row delete, which is what lets the
 * phone's incremental pulls apply the delete.
 */
export async function upsertRecord(
  client: SupabaseClient,
  key: string,
  payload: unknown,
  deletedAt?: string,
): Promise<void> {
  const { error } = await client.rpc('upsert_sync_record', {
    p_record_key: key,
    p_payload: payload,
    p_deleted_at: deletedAt ?? null,
  });
  if (error) throw new Error(`Push failed: ${error.message}`);
}