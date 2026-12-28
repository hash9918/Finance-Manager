import type { SyncPullResponse, SyncPushResponse } from '@finmanager/shared';
import { toast } from 'sonner';
import { db } from '../db/database';
import { apiFetch } from '../lib/apiClient';
import { registerOnLocalWrite } from '../repositories/dexieRepositories';
import { setSyncState } from './syncStore';

const SYNC_META_KEY = 'default';
const PERIODIC_INTERVAL_MS = 30_000;
const BASE_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;
const PUSH_BATCH_SIZE = 100;

let isSyncing = false;
let pendingRerun = false;
let backoffAttempts = 0;
let backoffTimer: number | null = null;
let periodicTimer: number | null = null;
let writeDebounceTimer: number | null = null;
let activeUserId: string | null = null;

async function refreshPendingCount(): Promise<number> {
  const count = await db.outbox.count();
  setSyncState({ pendingCount: count });
  return count;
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

async function pushOutbox(): Promise<number> {
  let syncedCount = 0;

  while (true) {
    const batch = await db.outbox.orderBy('createdAt').limit(PUSH_BATCH_SIZE).toArray();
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
        const entry = batch.find((b) => b.opId === result.opId);
        if (entry) {
          await db.outbox.update(result.opId, {
            attempts: entry.attempts + 1,
            lastError: result.error ?? 'Unknown sync error',
          });
        }
      }
    }

    if (removableIds.length > 0) {
      await db.outbox.bulkDelete(removableIds);
    }

    if (batch.length < PUSH_BATCH_SIZE || removableIds.length === 0) {
      break;
    }
  }

  return syncedCount;
}

async function pullChanges(): Promise<void> {
  const meta = (await db.syncMeta.get(SYNC_META_KEY)) ?? {
    key: SYNC_META_KEY,
    cursor: 0,
    lastSyncAt: null,
  };

  const localCategoryCount = await db.categories.count();
  let cursor = localCategoryCount === 0 ? 0 : meta.cursor;
  let hasMore = true;

  while (hasMore) {
    const res = await apiFetch<SyncPullResponse>(`/api/sync/pull?cursor=${cursor}&limit=200`);

    await db.transaction('rw', [db.categories, db.transactions, db.syncMeta], async () => {
      for (const incoming of res.changes.categories) {
        const local = await db.categories.get(incoming.id);
        if (
          !local ||
          new Date(incoming.updatedAt).getTime() >= new Date(local.updatedAt).getTime()
        ) {
          await db.categories.put(incoming);
        }
      }

      for (const incoming of res.changes.transactions) {
        const local = await db.transactions.get(incoming.id);
        if (
          !local ||
          new Date(incoming.updatedAt).getTime() >= new Date(local.updatedAt).getTime()
        ) {
          await db.transactions.put({ ...incoming, syncState: 'synced' });
        }
      }

      cursor = res.cursor;
      const now = new Date().toISOString();
      await db.syncMeta.put({
        key: SYNC_META_KEY,
        cursor,
        lastSyncAt: now,
      });
    });

    hasMore = res.hasMore;
  }

  const updatedMeta = await db.syncMeta.get(SYNC_META_KEY);
  setSyncState({ lastSyncAt: updatedMeta?.lastSyncAt ?? null });
}

export async function runSync(): Promise<void> {
  if (!activeUserId) return;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const pendingCount = await refreshPendingCount();
    setSyncState({ status: 'offline', pendingCount });
    return;
  }

  if (isSyncing) {
    pendingRerun = true;
    return;
  }

  isSyncing = true;
  setSyncState({ status: 'syncing' });

  try {
    const pushedCount = await pushOutbox();
    await pullChanges();

    backoffAttempts = 0;
    const pendingCount = await refreshPendingCount();
    setSyncState({ status: 'synced', pendingCount });

    if (pushedCount > 0) {
      toast.success(
        pushedCount === 1 ? '1 entry synced' : `${pushedCount} entries synced`,
      );
    }
  } catch {
    const pendingCount = await refreshPendingCount();
    setSyncState({
      status: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'offline',
      pendingCount,
    });
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      scheduleBackoff();
    }
  } finally {
    isSyncing = false;
    if (pendingRerun) {
      pendingRerun = false;
      void runSync();
    }
  }
}

export function kickSyncDebounced(): void {
  void refreshPendingCount();
  if (!activeUserId) return;
  if (writeDebounceTimer !== null) {
    window.clearTimeout(writeDebounceTimer);
  }
  writeDebounceTimer = window.setTimeout(() => {
    writeDebounceTimer = null;
    void runSync();
  }, 400);
}

export function startSyncEngine(userId: string): () => void {
  activeUserId = userId;
  registerOnLocalWrite(kickSyncDebounced);

  const handleOnline = () => {
    backoffAttempts = 0;
    void runSync();
  };

  const handleOffline = () => {
    clearTimers();
    setSyncState({ status: 'offline' });
    void refreshPendingCount();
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
  const connectivityCheckTimer = window.setInterval(() => {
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

  void refreshPendingCount();
  void runSync();

  return () => {
    activeUserId = null;
    clearTimers();
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.clearInterval(connectivityCheckTimer);
    if (periodicTimer !== null) {
      window.clearInterval(periodicTimer);
      periodicTimer = null;
    }
  };
}
