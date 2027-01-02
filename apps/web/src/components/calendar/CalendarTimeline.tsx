import type { RefObject } from 'react';
import {
  type Category,
  type CurrencyCode,
  type Transaction,
} from '@finmanager/shared';
import { CalendarDays, Pencil, Trash2 } from 'lucide-react';
import { CategoryIcon } from '../ui/CategoryIcon';
import { MoneyText } from '../ui/MoneyText';
import { Skeleton } from '../ui/Skeleton';

function formatTxDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

interface LedgerGroup {
  dateKey: string;
  incomeMinor: number;
  expenseMinor: number;
  items: Transaction[];
}

interface CalendarTimelineProps {
  ledgerRef: RefObject<HTMLDivElement>;
  groups: LedgerGroup[];
  selectedDate: string | null;
  currency: CurrencyCode;
  categoryMap: Map<string, Category>;
  isLoading: boolean;
  onShowFullMonth: () => void;
  onBackToSelectedDay: () => void;
  hasSelectedDateMemory: boolean;
  onEdit: (tx: Transaction) => void;
  onDelete: (id: string) => void;
  formatDayHeading: (dateKey: string) => string;
}

export function CalendarTimeline({
  ledgerRef,
  groups,
  selectedDate,
  currency,
  categoryMap,
  isLoading,
  onShowFullMonth,
  onBackToSelectedDay,
  hasSelectedDateMemory,
  onEdit,
  onDelete,
  formatDayHeading,
}: CalendarTimelineProps) {
  const totalCount = groups.reduce((sum, g) => sum + g.items.length, 0);
  const selectedGroup = selectedDate ? groups[0] : null;

  return (
    <div ref={ledgerRef} className="scroll-mt-20 space-y-3 border-t border-subtle pt-5">
      {/* Compact section header with day totals & full-month toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="text-heading text-foreground">
            {selectedDate ? formatDayHeading(selectedDate) : 'Full Month Ledger'}
          </h2>
          <span className="text-xs text-muted">
            {isLoading ? 'Loading…' : `${totalCount} ${totalCount === 1 ? 'transaction' : 'transactions'}`}
          </span>
          {selectedGroup && (
            <div className="flex items-center gap-2.5 text-xs">
              {selectedGroup.incomeMinor > 0 && (
                <MoneyText
                  amountMinor={selectedGroup.incomeMinor}
                  currency={currency}
                  type="income"
                  showSign
                  className="font-medium"
                />
              )}
              {selectedGroup.expenseMinor > 0 && (
                <MoneyText
                  amountMinor={selectedGroup.expenseMinor}
                  currency={currency}
                  type="expense"
                  showSign
                  className="font-medium"
                />
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {selectedDate ? (
            <button
              type="button"
              onClick={onShowFullMonth}
              className="fm-btn-ghost h-8 px-2.5 text-xs text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
            >
              View full month
            </button>
          ) : (
            hasSelectedDateMemory && (
              <button
                type="button"
                onClick={onBackToSelectedDay}
                className="fm-btn-ghost h-8 px-2.5 text-xs text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
              >
                Selected day only
              </button>
            )
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="divide-y divide-subtle">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="flex h-12 items-center gap-3">
              <Skeleton className="h-6 w-6 shrink-0 rounded-lg" />
              <Skeleton className="h-3.5 w-1/2" />
              <Skeleton className="ml-auto h-3.5 w-16 shrink-0" />
            </div>
          ))}
        </div>
      ) : groups.length === 0 ? (
        <div className="flex items-center gap-3 rounded-xl bg-surface/40 px-4 py-5">
          <span className="fm-icon-container h-8 w-8">
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <p className="text-xs font-medium text-foreground">
              {selectedDate ? 'No transactions on this date' : 'No transactions recorded this month'}
            </p>
            <p className="text-[11px] text-muted">
              {selectedDate
                ? 'Select another highlighted date above or view the full month.'
                : 'Tap + to add your first transaction.'}
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <div key={group.dateKey}>
              {/* Group header shown only in Full Month mode */}
              {!selectedDate && (
                <div className="flex items-center justify-between gap-2 border-b border-subtle py-1.5 text-xs">
                  <span className="font-medium text-foreground">
                    {formatDayHeading(group.dateKey)}
                  </span>
                  <div className="flex items-center gap-2.5 text-[11px]">
                    {group.incomeMinor > 0 && (
                      <MoneyText
                        amountMinor={group.incomeMinor}
                        currency={currency}
                        type="income"
                        showSign
                        className="font-medium"
                      />
                    )}
                    {group.expenseMinor > 0 && (
                      <MoneyText
                        amountMinor={group.expenseMinor}
                        currency={currency}
                        type="expense"
                        showSign
                        className="font-medium"
                      />
                    )}
                  </div>
                </div>
              )}

              {/* Transaction rows with category, date & time */}
              <ul className="divide-y divide-subtle">
                {group.items.map((tx) => {
                  const cat = categoryMap.get(tx.categoryId);
                  const catName = cat?.name ?? 'Uncategorized';
                  const title = tx.description?.trim() || catName;
                  const dateTimeLabel = formatTxDateTime(tx.occurredAt);

                  return (
                    <li
                      key={tx.id}
                      className="group flex min-h-[54px] items-center justify-between gap-2.5 py-2 sm:gap-4"
                    >
                      {/* [Small icon] [Description + Category · Date, Time] */}
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <span
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-white"
                          style={{ backgroundColor: cat?.color ?? '#64748B' }}
                        >
                          <CategoryIcon name={cat?.icon ?? 'Tag'} className="h-3.5 w-3.5" />
                        </span>

                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[13px] font-medium text-foreground leading-tight">
                            {title}
                          </p>
                          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted leading-tight">
                            <span className="truncate font-medium text-subtle">{catName}</span>
                            <span aria-hidden="true">·</span>
                            <span className="shrink-0 tabular-nums">{dateTimeLabel}</span>
                          </p>
                        </div>
                      </div>

                      {/* [Payment mode] [Right-aligned Amount] [Actions] */}
                      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                        <span className="hidden rounded bg-surface px-1.5 py-0.5 text-[10px] font-medium text-muted sm:inline-block">
                          {tx.paymentMode}
                        </span>

                        <MoneyText
                          amountMinor={tx.amountMinor}
                          currency={tx.currency}
                          type={tx.type}
                          showSign
                          className="min-w-[4.5rem] text-right text-[13px] font-semibold"
                        />

                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => onEdit(tx)}
                            aria-label={`Edit transaction ${tx.description || catName}`}
                            className="flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDelete(tx.id)}
                            aria-label={`Delete transaction ${tx.description || catName}`}
                            className="flex h-7 w-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface hover:text-rose-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
