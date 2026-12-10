import { recordKey, type EntityKind, type SyncRow } from './protocol';

/**
 * The offline write queue: writes that were asked for while the connection
 * was down (or dropped on a network-shaped failure) stay queued in
 * localStorage until the store can send them. Queues are kept per account,
 * so a write made on one project or sign-in never rides into another.
 */

/** One write that has not reached the server yet. */
export interface PendingWrite {
  kind: EntityKind;
  id: string;
  payload: unknown;
  /** True for a tombstone push — the write deletes the record. */
  deleted: boolean;
  /** When the write entered the queue, ISO timestamp. */
  queuedAt: string;
}

const STORAGE_KEY = 'calstrack.writeQueue.v1';

/** Queues live side by side under one key, bucketed by account. */
type QueueFile = Record<string, PendingWrite[]>;

function readFile(): QueueFile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as QueueFile;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** The account bucket a queue belongs to: project URL plus email. */
export function accountKeyOf(url: string, email: string): string {
  return `${url}|${email}`;
}

/** The queued writes for one account, oldest first. */
export function loadQueue(accountKey: string): PendingWrite[] {
  const writes = readFile()[accountKey];
  return Array.isArray(writes) ? writes : [];
}

/** Persist one account's queue; an empty queue clears its bucket. */
export function saveQueue(accountKey: string, writes: PendingWrite[]): void {
  try {
    const file = readFile();
    if (writes.length === 0) delete file[accountKey];
    else file[accountKey] = writes;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(file));
  } catch {
    // Storage blocked or full — the queue still lives in memory this
    // session; it just will not survive a reload.
  }
}

/** Add one write to a queue, replacing any earlier write to the same
 *  record: the latest state wins, and a record never queues twice. */
export function upsertWrite(
  writes: PendingWrite[],
  write: PendingWrite,
): PendingWrite[] {
  const i = writes.findIndex(
    (w) => w.kind === write.kind && w.id === write.id,
  );
  if (i < 0) return [...writes, write];
  const next = [...writes];
  next[i] = write;
  return next;
}

/** True when a failure looks like the connection rather than the server:
 *  fetch-level errors mean "try again when online" (queue the write),
 *  anything else means the write was refused (surface it to the user). */
export function isNetworkError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /failed to fetch|fetcherror|networkerror|network request failed|err_connection|err_network|econnrefused|enotfound|etimedout|timed out/i.test(
    msg,
  );
}

/** Re-apply queued writes over freshly pulled rows, so a refresh (or a
 *  pull on boot) while offline never wipes edits the server has not seen
 *  yet. Each write lands as its optimistic local row would. */
export function applyPending(
  rows: SyncRow[],
  writes: PendingWrite[],
): SyncRow[] {
  let next = rows;
  for (const w of writes) {
    const key = recordKey(w.kind, w.id);
    const without = next.filter((r) => r.record_key !== key);
    next = w.deleted
      ? without
      : [
          ...without,
          {
            record_key: key,
            payload: w.payload,
            updated_at: w.queuedAt,
            deleted_at: null,
          },
        ];
  }
  return next;
}