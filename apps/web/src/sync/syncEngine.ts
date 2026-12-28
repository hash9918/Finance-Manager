import type { SyncPullResponse, SyncPushResponse } from '@finmanager/shared';
import { toast } from 'sonner';
import { db, type FinManagerDB } from '../db/database';
import { apiFetch } from '../lib/apiClient';
import { registerOnLocalWrite } from '../repositories/dexieRepositories';
import { setSyncState } from './syncStore';

const SYNC_META_KEY = 'default';
const PERIODIC_INTERVAL_MS = 30_000;
const WRITE_DEBOUNCE_MS = 2_500;
const BASE_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;
const PUSH_BATCH_SIZE = 100;
export const MAX_OUTBOX_ATTEMPTS = 5;

let isSyncing = false;
let pendingRerun = false;
let activeSyncPromise: Promise<void> | null = null;
let backoffAttempts = 0;
let backoffTimer: number | null = null;
let periodicTimer: number | null = null;
let writeDebounceTimer: number | null = null;
let connectivityCheckTimer: number | null = null;
let activeUserId: string | null = null;
let activeCleanup: (() => void) | null = null;

async function refreshPendingCounts(database: FinManagerDB = db): Promise<{
  pendingCount: number;
  failedCount: number;
}> {
  const all = await database.outbox.toArray();
  let pendingCount = 0;
  let failedCount = 0;
  for (const op of all) {
    if (op.attempts >= MAX_OUTBOX_ATTEMPTS) {
      failedCount += 1;
    } else {
      pendingCount += 1;
    }
  }
  setSyncState({ pendingCount, failedCount });
  return { pendingCount, failedCount };
}

function scheduleBackoff(): void {
  if (backoffTimer !== null) return;
  const delay = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, backoffAttempts));
  backoffAttempts += 1;
  backoffTimer = window.setTimeout(() => {
    backoffTimer = null;
    void runSync();
  }, delay);
}

function clearTimers(): void {
  if (backoffTimer !== null) {
    window.clearTimeout(backoffTimer);
    backoffTimer = null;
  }
  if (writeDebounceTimer !== null) {
    window.clearTimeout(writeDebounceTimer);
    writeDebounceTimer = null;
  }
}

export async function pushOutbox(database: FinManagerDB = db): Promise<{
  syncedCount: number;
  hadErrors: boolean;
  newlyQuarantined: number;
}> {
  let syncedCount = 0;
  let hadErrors = false;
  let newlyQuarantined = 0;

  while (true) {
    const batch = await database.outbox
      .orderBy('createdAt')
      .filter((op) => op.attempts < MAX_OUTBOX_ATTEMPTS)
      .limit(PUSH_BATCH_SIZE)
      .toArray();

    if (batch.length === 0) break;

    const res = await apiFetch<SyncPushResponse>('/api/sync/push', {
      method: 'POST',
      body: JSON.stringify({
        ops: batch.map((op) => ({
          opId: op.opId,
          entity: op.entity,
          entityId: op.entityId,
          operation: op.operation,
          payload: op.payload,
          clientUpdatedAt: op.clientUpdatedAt,
          createdAt: op.createdAt,
        })),
      }),
    });

    const removableIds: string[] = [];
    for (const result of res.results) {
      if (
        result.status === 'applied' ||
        result.status === 'duplicate' ||
        result.status === 'conflict_ignored'
      ) {
        removableIds.push(result.opId);
        if (result.status === 'applied') syncedCount += 1;
      } else {
        hadErrors = true;
        const entry = batch.find((b) => b.opId === result.opId);
        if (entry) {
          const nextAttempts = entry.attempts + 1;
          if (nextAttempts >= MAX_OUTBOX_ATTEMPTS) {
            newlyQuarantined += 1;
          }
          await database.outbox.update(result.opId, {
            attempts: nextAttempts,
            lastError: result.error ?? 'Unknown sync error',
          });
        }
      }
    }

    if (removableIds.length > 0) {
      await database.outbox.bulkDelete(removableIds);
    }

    // Stop looping if nothing was removed (all failed and still below max attempts, or quarantined)
    if (batch.length < PUSH_BATCH_SIZE || removableIds.length === 0) {
      break;
    }
  }

  return { syncedCount, hadErrors, newlyQuarantined };
}

export async function pullChanges(database: FinManagerDB = db): Promise<void> {
  const meta = (await database.syncMeta.get(SYNC_META_KEY)) ?? {
    key: SYNC_META_KEY,
    cursor: 0,
    lastSyncAt: null,
  };

  const localCategoryCount = await database.categories.count();
  let cursor = localCategoryCount === 0 ? 0 : meta.cursor;
  let hasMore = true;

  while (hasMore) {
    const res = await apiFetch<SyncPullResponse>(`/api/sync/pull?cursor=${cursor}&limit=200`);

    await database.transaction(
      'rw',
      [
        database.categories,
        database.transactions,
        database.budgets,
        database.recurringRules,
        database.outbox,
        database.syncMeta,
      ],
      async () => {
        const pendingOps = await database.outbox.toArray();
        const pendingEntityIds = new Set(pendingOps.map((o) => o.entityId));

        for (const incoming of res.changes.categories) {
          if (pendingEntityIds.has(incoming.id)) continue;
          const local = await database.categories.get(incoming.id);
          if (
            !local ||
            new Date(incoming.updatedAt).getTime() >= new Date(local.updatedAt).getTime()
          ) {
            await database.categories.put(incoming);
          }
        }

        for (const incoming of res.changes.transactions) {
          if (pendingEntityIds.has(incoming.id)) continue;
          const local = await database.transactions.get(incoming.id);
          if (
            !local ||
            new Date(incoming.updatedAt).getTime() >= new Date(local.updatedAt).getTime()
          ) {
            await database.transactions.put({ ...incoming, syncState: 'synced' });
          }
        }

        for (const incoming of res.changes.budgets ?? []) {
          if (pendingEntityIds.has(incoming.id)) continue;
          const local = await database.budgets.get(incoming.id);
          if (
            !local ||
            new Date(incoming.updatedAt).getTime() >= new Date(local.updatedAt).getTime()
          ) {
            await database.budgets.put(incoming);
          }
        }

        for (const incoming of res.changes.recurringRules ?? []) {
          if (pendingEntityIds.has(incoming.id)) continue;
          const local = await database.recurringRules.get(incoming.id);
          if (
            !local ||
            new Date(incoming.updatedAt).getTime() >= new Date(local.updatedAt).getTime()
          ) {
            await database.recurringRules.put(incoming);
          }
        }

        cursor = res.cursor;
        const now = new Date().toISOString();
        await database.syncMeta.put({
          key: SYNC_META_KEY,
          cursor,
          lastSyncAt: now,
        });
      },
    );

    hasMore = res.hasMore;
  }

  const updatedMeta = await database.syncMeta.get(SYNC_META_KEY);
  setSyncState({ lastSyncAt: updatedMeta?.lastSyncAt ?? null });
}

export async function runSync(database: FinManagerDB = db): Promise<void> {
  if (!activeUserId) return;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    await refreshPendingCounts(database);
    setSyncState({ status: 'offline' });
    return;
  }

  if (isSyncing) {
    pendingRerun = true;
    if (activeSyncPromise) {
      await activeSyncPromise;
    }
    return;
  }

  const execute = async (): Promise<void> => {
    isSyncing = true;
    setSyncState({ status: 'syncing' });

    try {
      const { syncedCount, hadErrors, newlyQuarantined } = await pushOutbox(database);
      await pullChanges(database);

      const { pendingCount, failedCount } = await refreshPendingCounts(database);

      if (newlyQuarantined > 0) {
        toast.error(
          `${newlyQuarantined} change${newlyQuarantined === 1 ? '' : 's'} failed to sync after ${MAX_OUTBOX_ATTEMPTS} attempts`,
        );
      }

      if (syncedCount > 0) {
        toast.success(
          syncedCount === 1 ? '1 entry synced' : `${syncedCount} entries synced`,
        );
      }

      if (hadErrors || pendingCount > 0) {
        setSyncState({ status: 'offline', pendingCount, failedCount });
        if (typeof navigator === 'undefined' || navigator.onLine) {
          scheduleBackoff();
        }
      } else {
        backoffAttempts = 0;
        setSyncState({ status: 'synced', pendingCount: 0, failedCount });
      }
    } catch {
      await refreshPendingCounts(database);
      setSyncState({ status: 'offline' });
      if (typeof navigator === 'undefined' || navigator.onLine) {
        scheduleBackoff();
      }
    } finally {
      isSyncing = false;
      activeSyncPromise = null;
      if (pendingRerun) {
        pendingRerun = false;
        await runSync(database);
      }
    }
  };

  activeSyncPromise = execute();
  await activeSyncPromise;
}

export function kickSyncDebounced(): void {
  void refreshPendingCounts();
  if (!activeUserId) return;
  if (writeDebounceTimer !== null) {
    window.clearTimeout(writeDebounceTimer);
  }
  writeDebounceTimer = window.setTimeout(() => {
    writeDebounceTimer = null;
    void runSync();
  }, WRITE_DEBOUNCE_MS);
}

export function stopSyncEngine(): void {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  activeUserId = null;
  isSyncing = false;
  pendingRerun = false;
  activeSyncPromise = null;
  backoffAttempts = 0;
  clearTimers();
}

export function startSyncEngine(userId: string): () => void {
  if (activeCleanup) {
    activeCleanup();
  }

  activeUserId = userId;
  registerOnLocalWrite(kickSyncDebounced);

  const handleOnline = () => {
    backoffAttempts = 0;
    void runSync();
  };

  const handleOffline = () => {
    clearTimers();
    setSyncState({ status: 'offline' });
    void refreshPendingCounts();
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      void runSync();
    }
  };

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  let lastKnownOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  connectivityCheckTimer = window.setInterval(() => {
    const currentlyOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    if (currentlyOnline !== lastKnownOnline) {
      lastKnownOnline = currentlyOnline;
      if (currentlyOnline) {
        handleOnline();
      } else {
        handleOffline();
      }
    }
  }, 1000);

  periodicTimer = window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      void runSync();
    }
  }, PERIODIC_INTERVAL_MS);

  void refreshPendingCounts();
  void runSync();

  const cleanup = () => {
    activeUserId = null;
    clearTimers();
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    if (connectivityCheckTimer !== null) {
      window.clearInterval(connectivityCheckTimer);
      connectivityCheckTimer = null;
    }
    if (periodicTimer !== null) {
      window.clearInterval(periodicTimer);
      periodicTimer = null;
    }
  };

  activeCleanup = cleanup;
  return cleanup;
}
