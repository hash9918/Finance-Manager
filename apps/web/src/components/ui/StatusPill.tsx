import { CheckCircle2, CloudOff, RefreshCw } from 'lucide-react';
import type { SyncStatus } from '@finmanager/shared';
import { runSync } from '../../sync/syncEngine';
import { useSyncState } from '../../sync/syncStore';

interface StatusPillProps {
  status?: SyncStatus;
  compact?: boolean;
}

const STATUS_META: Record<
  SyncStatus,
  {
    label: string;
    pillClass: string;
    dotClass: string;
    Icon: typeof CheckCircle2;
    spin?: boolean;
  }
> = {
  synced: {
    label: 'Synced',
    pillClass: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    dotClass: 'bg-emerald-500',
    Icon: CheckCircle2,
  },
  syncing: {
    label: 'Syncing',
    pillClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    dotClass: 'bg-amber-500',
    Icon: RefreshCw,
    spin: true,
  },
  offline: {
    label: 'Offline',
    pillClass: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
    dotClass: 'bg-rose-500',
    Icon: CloudOff,
  },
};

export function StatusPill({ status, compact = false }: StatusPillProps) {
  const syncState = useSyncState();
  const effectiveStatus: SyncStatus = status ?? syncState.status;
  const meta = STATUS_META[effectiveStatus];
  const Icon = meta.Icon;
  const pending = syncState.pendingCount + syncState.failedCount;

  return (
    <button
      type="button"
      onClick={() => void runSync()}
      aria-label={`Sync status: ${meta.label}${pending > 0 ? `, ${pending} pending` : ''}`}
      title={
        syncState.failedCount > 0
          ? `${syncState.failedCount} failed change${syncState.failedCount === 1 ? '' : 's'} — click to retry`
          : pending > 0
            ? `${pending} pending change${pending === 1 ? '' : 's'} — click to sync`
            : `Status: ${meta.label} — click to sync`
      }
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full text-xs font-medium transition-opacity hover:opacity-85 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${
        compact ? 'h-8 w-8 p-0' : 'h-7 px-2.5'
      } ${meta.pillClass}`}
    >
      <Icon
        className={`h-3.5 w-3.5 shrink-0 ${meta.spin ? 'animate-spin' : ''}`}
        aria-hidden="true"
      />
      {!compact && <span className="leading-none">{meta.label}</span>}
      {!compact && pending > 0 && (
        <span className="inline-flex min-w-[16px] items-center justify-center rounded-full bg-current/15 px-1 font-mono text-[10px] font-semibold leading-none tabular-nums">
          {pending}
        </span>
      )}
    </button>
  );
}
