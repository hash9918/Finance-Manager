import { useSyncExternalStore } from 'react';
import type { SyncStatus } from '@finmanager/shared';

export interface SyncStateSnapshot {
  status: SyncStatus;
  pendingCount: number;
  failedCount: number;
  lastSyncAt: string | null;
}

let snapshot: SyncStateSnapshot = {
  status: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced',
  pendingCount: 0,
  failedCount: 0,
  lastSyncAt: null,
};

const listeners = new Set<() => void>();

export function getSyncState(): SyncStateSnapshot {
  return snapshot;
}

export function setSyncState(partial: Partial<SyncStateSnapshot>): void {
  const next: SyncStateSnapshot = { ...snapshot, ...partial };
  if (
    next.status === snapshot.status &&
    next.pendingCount === snapshot.pendingCount &&
    next.failedCount === snapshot.failedCount &&
    next.lastSyncAt === snapshot.lastSyncAt
  ) {
    return;
  }
  snapshot = next;
  for (const listener of listeners) listener();
}

export function subscribeSyncState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSyncState(): SyncStateSnapshot {
  return useSyncExternalStore(subscribeSyncState, getSyncState, getSyncState);
}
