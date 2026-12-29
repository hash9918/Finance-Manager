import { useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CURRENCY_CONFIG,
  groupTransactionsByDate,
  summarizeMonthByDay,
  type Transaction,
} from '@finmanager/shared';
import { ChevronLeft, ChevronRight, Pencil, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { QuickAddDrawer } from '../components/transactions/QuickAddDrawer';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import { MoneyText } from '../components/ui/MoneyText';
import { Skeleton, SkeletonCard } from '../components/ui/Skeleton';
import { useAuth } from '../contexts/useAuth';
import { usePrivacy } from '../contexts/usePrivacy';
import { useCategories } from '../hooks/useCategories';
import { useDeleteTransaction, useTransactionsInRange } from '../hooks/useTransactions';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function currentMonthString(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y ?? 2026, (m ?? 1) - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(
    new Date(y ?? 2026, (m ?? 1) - 1, 1),
  );
}

function formatDayHeading(dateKey: string): string {
  const d = new Date(`${dateKey}T00:00:00.000Z`);
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d);
}

function formatCompactMinor(minor: number, symbol: string): string {
  const major = Math.round(minor / 100);
  if (major >= 100000) return `${symbol}${(major / 100000).toFixed(1)}L`;
  if (major >= 1000) return `${symbol}${(major / 1000).toFixed(1)}k`;
  return `${symbol}${major}`;
}

export function CalendarPage() {
  const { user } = useAuth();
  const { privacyBlur } = usePrivacy();
  const currency = user?.defaultCurrency ?? 'INR';
  const symbol = CURRENCY_CONFIG[currency].symbol;

  const [month, setMonth] = useState<string>(currentMonthString);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const deleteTx = useDeleteTransaction();
  const ledgerRef = useRef<HTMLDivElement>(null);

  const handleDelete = async (id: string) => {
    try {
      await deleteTx.mutateAsync(id);
      toast.success('Transaction deleted');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete transaction');
    }
  };

  const { fromIso, toIso, calendarCells } = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    const year = y ?? 2026;
    const monthIndex = (m ?? 1) - 1;
    const firstDay = new Date(Date.UTC(year, monthIndex, 1));
    const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
    const startWeekday = firstDay.getUTCDay();

    const cells: Array<{ dateKey: string; day: number } | null> = [];
    for (let i = 0; i < startWeekday; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        day: d,
        dateKey: `${month}-${String(d).padStart(2, '0')}`,
      });
    }

    const prevDay = new Date(Date.UTC(year, monthIndex, 0)).toISOString().slice(0, 10);
    const nextDay = new Date(Date.UTC(year, monthIndex + 1, 1)).toISOString().slice(0, 10);

    return {
      fromIso: `${prevDay}T00:00:00.000Z`,
      toIso: `${nextDay}T23:59:59.999Z`,
      calendarCells: cells,
    };
  }, [month]);

  const { data: categories = [] } = useCategories();
  const { data: monthTransactions, isLoading } = useTransactionsInRange(fromIso, toIso);

  const categoryMap = useMemo(() => {
    const map = new Map<string, (typeof categories)[number]>();
    for (const c of categories) map.set(c.id, c);
    return map;
  }, [categories]);

  const daySummary = useMemo(
    () => summarizeMonthByDay(monthTransactions, month),
    [monthTransactions, month],
  );

  const monthlyDailyAverageMinor = useMemo(() => {
    const entries = Object.values(daySummary);
    const spendingDays = entries.filter((d) => d.expenseMinor > 0);
    if (spendingDays.length === 0) return 0;
    const totalExpense = spendingDays.reduce((sum, d) => sum + d.expenseMinor, 0);
    return Math.round(totalExpense / spendingDays.length);
  }, [daySummary]);

  const groups = useMemo(() => {
    const allGroups = groupTransactionsByDate(monthTransactions);
    if (!selectedDate) return allGroups;
    return allGroups.filter((g) => g.dateKey === selectedDate);
  }, [monthTransactions, selectedDate]);

  const handleSelectDate = (dateKey: string) => {
    if (selectedDate === dateKey) {
      setSelectedDate(null);
      return;
    }
    setSelectedDate(dateKey);
    window.setTimeout(() => {
      ledgerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  return (
    <section aria-labelledby="calendar-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 id="calendar-heading" className="text-2xl font-semibold tracking-tight">
            Calendar
          </h1>
          <p className="mt-1 text-sm text-muted">
            Daily spending heatmap from your offline ledger.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setMonth(currentMonthString());
              setSelectedDate(null);
            }}
            className="rounded-xl border border-subtle bg-card px-3 py-1.5 text-xs font-medium text-muted hover:text-foreground"
          >
            Today
          </button>

          <div className="flex items-center gap-1 rounded-xl border border-subtle bg-card px-2 py-1">
            <button
              type="button"
              onClick={() => {
                setMonth((m) => shiftMonth(m, -1));
                setSelectedDate(null);
              }}
              aria-label="Previous month"
              className="rounded-lg p-1 text-muted hover:bg-surface hover:text-foreground"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="min-w-[116px] text-center text-xs font-medium text-foreground">
              {formatMonthLabel(month)}
            </span>
            <button
              type="button"
              onClick={() => {
                setMonth((m) => shiftMonth(m, 1));
                setSelectedDate(null);
              }}
              aria-label="Next month"
              className="rounded-lg p-1 text-muted hover:bg-surface hover:text-foreground"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* 7-column glassmorphic month grid */}
      <div className="rounded-3xl border border-subtle bg-card/70 p-4 shadow-sm backdrop-blur-xl dark:shadow-card-dark sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-subtle/60 pb-2.5 text-[11px] text-muted">
          <span className="font-mono tabular-nums">
            Monthly Daily Avg:{' '}
            <span className="font-semibold text-foreground">
              {privacyBlur
                ? `${symbol} ••••••`
                : formatCompactMinor(monthlyDailyAverageMinor, symbol)}
            </span>
          </span>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500/35" />
              Below avg
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-amber-500/40" />
              Near avg
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-rose-500/45" />
              High
            </span>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium uppercase tracking-wider text-muted">
          {WEEKDAYS.map((day) => (
            <div key={day} className="py-1.5">
              {day}
            </div>
          ))}
        </div>

        {isLoading ? (
          <div className="mt-2 grid grid-cols-7 gap-1.5">
            {Array.from({ length: 35 }).map((_, idx) => (
              <Skeleton key={idx} className="h-14 w-full rounded-xl sm:h-16" />
            ))}
          </div>
        ) : (
          <div className="mt-2 grid grid-cols-7 gap-1.5">
            {calendarCells.map((cell, idx) => {
              if (!cell) {
                return <div key={`empty-${idx}`} aria-hidden="true" className="h-14 sm:h-16" />;
              }
              const summary = daySummary[cell.dateKey];
              const isSelected = selectedDate === cell.dateKey;
              const expenseMinor = summary?.expenseMinor ?? 0;
              const ratio =
                monthlyDailyAverageMinor > 0 && expenseMinor > 0
                  ? expenseMinor / monthlyDailyAverageMinor
                  : 0;
              // Monthly average fills the bucket to 50%; >= 2x average fills to 100%
              const fillPercent =
                expenseMinor > 0
                  ? Math.min(100, Math.max(10, Math.round(ratio * 50)))
                  : 0;
              const bucketColorClass =
                ratio >= 1.35
                  ? 'border-t border-rose-400/60 bg-rose-500/25'
                  : ratio >= 0.85
                    ? 'border-t border-amber-400/55 bg-amber-500/25'
                    : 'border-t border-emerald-400/45 bg-emerald-500/20';

              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  onClick={() => handleSelectDate(cell.dateKey)}
                  aria-pressed={isSelected}
                  aria-label={
                    expenseMinor > 0 && monthlyDailyAverageMinor > 0
                      ? `${formatDayHeading(cell.dateKey)}: spent ${formatCompactMinor(expenseMinor, symbol)}, ${Math.round(ratio * 100)}% of monthly average`
                      : formatDayHeading(cell.dateKey)
                  }
                  className={`relative flex h-14 flex-col items-center justify-between overflow-hidden rounded-xl border p-1.5 text-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:h-16 sm:p-2 ${
                    isSelected
                      ? 'border-indigo-500/60 text-foreground'
                      : 'border-subtle/60 bg-surface/35 text-foreground hover:bg-surface/70'
                  }`}
                >
                  {fillPercent > 0 && (
                    <motion.div
                      aria-hidden="true"
                      initial={{ height: 0 }}
                      animate={{ height: `${fillPercent}%` }}
                      transition={{ type: 'spring', stiffness: 260, damping: 28 }}
                      className={`pointer-events-none absolute inset-x-0 bottom-0 ${bucketColorClass}`}
                    />
                  )}
                  {isSelected && (
                    <motion.span
                      layoutId="calendar-selected-day"
                      transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                      className="absolute inset-0 rounded-xl border border-indigo-500/70 bg-indigo-500/15"
                    />
                  )}
                  <span className="relative z-10 text-xs font-medium tabular-nums">
                    {cell.day}
                  </span>

                  {summary && (
                    <div className="relative z-10 flex flex-col items-center gap-0.5">
                      {summary.expenseMinor > 0 && !privacyBlur && (
                        <span className="hidden font-mono text-[9px] font-medium tabular-nums text-rose-400 sm:inline">
                          -{formatCompactMinor(summary.expenseMinor, symbol)}
                        </span>
                      )}
                      <div className="flex items-center gap-1">
                        {summary.hasExpense && (
                          <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
                        )}
                        {summary.hasIncome && (
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        )}
                      </div>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Grouped daily ledger */}
      <div ref={ledgerRef} className="space-y-3 scroll-mt-20">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-foreground">
            {selectedDate ? formatDayHeading(selectedDate) : 'Month Ledger'}
          </h2>
          {selectedDate && (
            <button
              type="button"
              onClick={() => setSelectedDate(null)}
              className="inline-flex items-center gap-1 rounded-full border border-subtle bg-card px-2.5 py-1 text-[11px] font-medium text-muted hover:text-foreground"
            >
              <X className="h-3 w-3" aria-hidden="true" />
              Show full month
            </button>
          )}
        </div>

        {isLoading ? (
          <SkeletonCard lines={4} />
        ) : groups.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-subtle bg-card/60 p-10 text-center">
            <p className="text-sm font-medium text-foreground">
              {selectedDate ? 'No transactions on this day' : 'No transactions this month'}
            </p>
            <p className="mt-1 text-xs text-muted">
              Select another date or add a transaction with the <span className="font-semibold">+</span> button.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {groups.map((group, groupIdx) => (
              <motion.div
                key={group.dateKey}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: Math.min(groupIdx * 0.04, 0.28) }}
                className="overflow-hidden rounded-2xl border border-subtle bg-card shadow-sm dark:shadow-card-dark"
              >
                <div className="flex items-center justify-between border-b border-subtle bg-surface/40 px-4 py-2.5">
                  <span className="text-xs font-semibold text-foreground">
                    {formatDayHeading(group.dateKey)}
                  </span>
                  <div className="flex items-center gap-3 text-xs">
                    {group.incomeMinor > 0 && (
                      <MoneyText
                        amountMinor={group.incomeMinor}
                        currency={currency}
                        type="income"
                        showSign
                        className="text-[11px] font-medium"
                      />
                    )}
                    {group.expenseMinor > 0 && (
                      <MoneyText
                        amountMinor={group.expenseMinor}
                        currency={currency}
                        type="expense"
                        showSign
                        className="text-[11px] font-medium"
                      />
                    )}
                  </div>
                </div>

                <ul className="divide-y divide-subtle/60">
                  {group.items.map((tx) => {
                    const cat = categoryMap.get(tx.categoryId);
                    return (
                      <li
                        key={tx.id}
                        className="flex items-center justify-between gap-3 px-4 py-3"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white"
                            style={{ backgroundColor: cat?.color ?? '#64748B' }}
                          >
                            <CategoryIcon name={cat?.icon ?? 'Tag'} className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-foreground">
                              {tx.description || cat?.name || 'Transaction'}
                            </p>
                            <p className="text-[11px] text-muted">
                              {cat?.name ?? 'Uncategorized'} · {tx.paymentMode}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                          <MoneyText
                            amountMinor={tx.amountMinor}
                            currency={tx.currency}
                            type={tx.type}
                            showSign
                            className="text-sm font-semibold"
                          />
                          <button
                            type="button"
                            onClick={() => setEditingTx(tx)}
                            aria-label={`Edit transaction ${tx.description || cat?.name || ''}`}
                            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-surface hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(tx.id)}
                            aria-label={`Delete transaction ${tx.description || cat?.name || ''}`}
                            className="rounded-lg p-1.5 text-muted transition-colors hover:bg-surface hover:text-rose-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </motion.div>
            ))}
          </div>
        )}
      </div>

      <QuickAddDrawer
        open={editingTx !== null}
        editingTransaction={editingTx}
        onClose={() => setEditingTx(null)}
      />
    </section>
  );
}
