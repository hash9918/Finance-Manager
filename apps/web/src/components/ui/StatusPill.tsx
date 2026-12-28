import { useEffect, useState } from 'react';
import { CloudOff, RefreshCw, CheckCircle2 } from 'lucide-react';
import type { SyncStatus } from '@finmanager/shared';

interface StatusPillProps {
  status?: SyncStatus;
  compact?: boolean;
}

const STATUS_META: Record<
  SyncStatus,
  {
    label: string;
    dotClass: string;
    pillClass: string;
    Icon: typeof CheckCircle2;
    spin?: boolean;
  }
> = {
  synced: {
    label: 'Synced',
    dotClass: 'bg-emerald-400',
    pillClass:
      'border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    Icon: CheckCircle2,
  },
  syncing: {
    label: 'Syncing',
    dotClass: 'bg-amber-400',
    pillClass:
      'border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-400',
    Icon: RefreshCw,
    spin: true,
  },
  offline: {
    label: 'Offline',
    dotClass: 'bg-rose-400',
    pillClass:
      'border-rose-500/20 bg-rose-500/10 text-rose-600 dark:text-rose-400',
    Icon: CloudOff,
  },
};

export function StatusPill({ status, compact = false }: StatusPillProps) {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const effectiveStatus: SyncStatus = status ?? (isOnline ? 'synced' : 'offline');
  const meta = STATUS_META[effectiveStatus];
  const Icon = meta.Icon;

  return (
    <span
      role="status"
      aria-label={`Sync status: ${meta.label}`}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${meta.pillClass}`}
    >
      <Icon
        className={`h-3.5 w-3.5 shrink-0 ${meta.spin ? 'animate-spin' : ''}`}
        aria-hidden="true"
      />
      {!compact && <span>{meta.label}</span>}
    </span>
  );
}
