import { useMemo } from 'react';
import {
  toLocalDateKey,
  type Category,
  type CurrencyCode,
  type Transaction,
} from '@finmanager/shared';
import { ArrowRight, ReceiptText } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CategoryIcon } from '../ui/CategoryIcon';
import { MoneyText } from '../ui/MoneyText';
import { Skeleton } from '../ui/Skeleton';

interface RecentTransactionsProps {
  transactions: Transaction[];
  categories: Category[];
  currency: CurrencyCode;
  isLoading: boolean;
}

function formatRelativeDateTime(iso: string, todayKey: string): string {
  const dateKey = toLocalDateKey(iso, 'Asia/Kolkata');
  const dateObj = new Date(iso);
  const timeStr = Number.isNaN(dateObj.getTime())
    ? ''
    : new Intl.DateTimeFormat('en-IN', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }).format(dateObj);

  let dateStr: string;
  if (dateKey === todayKey) {
    dateStr = 'Today';
  } else {
    const todayMs = Date.parse(`${todayKey}T00:00:00Z`);
    const txMs = Date.parse(`${dateKey}T00:00:00Z`);
    const diffDays = Math.round((todayMs - txMs) / 86_400_000);
    if (diffDays === 1) {
      dateStr = 'Yesterday';
    } else if (diffDays > 1 && diffDays < 7) {
      dateStr = `${diffDays}d ago`;
    } else {
      dateStr = new Intl.DateTimeFormat('en-IN', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
      }).format(new Date(txMs));
    }
  }

  return timeStr ? `${dateStr}, ${timeStr}` : dateStr;
}

export function RecentTransactions({
  transactions,
  categories,
  currency,
  isLoading,
}: RecentTransactionsProps) {
  const todayKey = useMemo(
    () => toLocalDateKey(new Date().toISOString(), 'Asia/Kolkata'),
    [],
  );

  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>();
    for (const c of categories) map.set(c.id, c);
    return map;
  }, [categories]);

  const recent = useMemo(() => {
    return transactions
      .filter((tx) => tx.deletedAt === null)
      .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
      .slice(0, 6);
  }, [transactions]);

  return (
    <div className="flex flex-col space-y-3">
      <div className="flex items-center justify-between gap-3 border-b border-subtle pb-2.5">
        <div>
          <h2 className="text-heading text-foreground">Recent activity</h2>
          <p className="text-xs text-muted">Latest ledger entries</p>
        </div>
        <Link
          to="/calendar"
          className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-indigo-600 transition-colors hover:text-indigo-500 dark:text-indigo-400"
        >
          <span>View all</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {isLoading ? (
        <div className="divide-y divide-subtle">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="flex h-12 items-center gap-3">
              <Skeleton className="h-6 w-6 shrink-0 rounded-md" />
              <div className="min-w-0 flex-1 space-y-1">
                <Skeleton className="h-3.5 w-2/3" />
                <Skeleton className="h-2.5 w-1/3" />
              </div>
              <Skeleton className="h-3.5 w-14 shrink-0" />
            </div>
          ))}
        </div>
      ) : recent.length === 0 ? (
        <div className="flex items-center gap-3 rounded-xl bg-surface/40 px-4 py-6">
          <span className="fm-icon-container h-8 w-8">
            <ReceiptText className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <p className="text-xs font-medium text-foreground">No transactions yet</p>
            <p className="text-[11px] text-muted">
              Add your first income or expense to start tracking cash flow.
            </p>
          </div>
        </div>
      ) : (
        <ul className="divide-y divide-subtle">
          {recent.map((tx) => {
            const cat = categoryMap.get(tx.categoryId);
            const catName = cat?.name ?? 'Uncategorized';
            const catColor = cat?.color ?? '#64748B';
            const label = tx.description?.trim() || catName;

            return (
              <li
                key={tx.id}
                className="flex min-h-[48px] items-center justify-between gap-3 py-2"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-white"
                    style={{ backgroundColor: catColor }}
                  >
                    <CategoryIcon name={cat?.icon ?? 'Tag'} className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-foreground leading-tight">
                      {label}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-subtle leading-tight">
                      <span className="truncate">{catName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="shrink-0 tabular-nums">
                        {formatRelativeDateTime(tx.occurredAt, todayKey)}
                      </span>
                    </p>
                  </div>
                </div>

                <MoneyText
                  amountMinor={tx.amountMinor}
                  currency={currency}
                  type={tx.type}
                  showSign
                  className="shrink-0 text-right text-[13px] font-semibold"
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
