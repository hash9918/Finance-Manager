import { useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CURRENCY_CONFIG,
  formatMinorUnits,
  groupTransactionsByDate,
  summarizeMonthByDay,
  toLocalDateKey,
  type Transaction,
} from '@finmanager/shared';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { CalendarMonthGrid } from '../components/calendar/CalendarMonthGrid';
import { CalendarTimeline } from '../components/calendar/CalendarTimeline';
import { CalendarYearGrid } from '../components/calendar/CalendarYearGrid';
import { QuickAddDrawer } from '../components/transactions/QuickAddDrawer';
import { useAuth } from '../contexts/useAuth';
import { usePrivacy } from '../contexts/usePrivacy';
import { useCategories } from '../hooks/useCategories';
import { useDeleteTransaction, useTransactionsInRange } from '../hooks/useTransactions';

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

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

export function CalendarPage() {
  const { user } = useAuth();
  const { privacyBlur } = usePrivacy();
  const currency = user?.defaultCurrency ?? 'INR';
  const symbol = CURRENCY_CONFIG[currency].symbol;

  const todayKey = useMemo(
    () => toLocalDateKey(new Date().toISOString(), 'Asia/Kolkata'),
    [],
  );

  const [month, setMonth] = useState<string>(currentMonthString);
  const [viewMode, setViewMode] = useState<'month' | 'year'>('month');
  // Default to today's date so the transaction list below stays compact and focused
  const [selectedDate, setSelectedDate] = useState<string | null>(todayKey);
  const [lastSelectedDate, setLastSelectedDate] = useState<string>(todayKey);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const deleteTx = useDeleteTransaction();
  const ledgerRef = useRef<HTMLDivElement>(null);

  const activeYear = Number(month.slice(0, 4)) || new Date().getFullYear();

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

  const yearFromIso = `${activeYear - 1}-12-31T00:00:00.000Z`;
  const yearToIso = `${activeYear + 1}-01-01T23:59:59.999Z`;
  const { data: yearTransactions, isLoading: isYearLoading } = useTransactionsInRange(
    yearFromIso,
    yearToIso,
  );

  const yearSummary = useMemo(() => {
    const prefix = `${activeYear}-`;
    const months = Array.from({ length: 12 }, (_, idx) => {
      const m = String(idx + 1).padStart(2, '0');
      return {
        monthKey: `${activeYear}-${m}`,
        label: MONTH_LABELS[idx] ?? m,
        incomeMinor: 0,
        expenseMinor: 0,
        count: 0,
      };
    });

    let totalExpenseMinor = 0;
    let totalIncomeMinor = 0;
    let totalCount = 0;

    for (const tx of yearTransactions ?? []) {
      if (tx.deletedAt !== null || !tx.occurredAt.startsWith(prefix)) continue;
      const monthIdx = Number(tx.occurredAt.slice(5, 7)) - 1;
      const bucket = months[monthIdx];
      if (!bucket) continue;

      bucket.count += 1;
      totalCount += 1;
      if (tx.type === 'income') {
        bucket.incomeMinor += tx.amountMinor;
        totalIncomeMinor += tx.amountMinor;
      } else {
        bucket.expenseMinor += tx.amountMinor;
        totalExpenseMinor += tx.amountMinor;
      }
    }

    const activeExpenseMonths = months.filter((m) => m.expenseMinor > 0).length;
    const avgMonthlyExpenseMinor =
      activeExpenseMonths > 0 ? Math.round(totalExpenseMinor / activeExpenseMonths) : 0;

    return {
      months,
      totalExpenseMinor,
      totalIncomeMinor,
      netMinor: totalIncomeMinor - totalExpenseMinor,
      totalCount,
      avgMonthlyExpenseMinor,
    };
  }, [yearTransactions, activeYear]);

  const categoryMap = useMemo(() => {
    const map = new Map<string, (typeof categories)[number]>();
    for (const c of categories) map.set(c.id, c);
    return map;
  }, [categories]);

  const daySummary = useMemo(
    () => summarizeMonthByDay(monthTransactions, month),
    [monthTransactions, month],
  );

  const { monthlyTotalExpenseMinor, monthlyTotalIncomeMinor, monthlyDailyAverageMinor } = useMemo(() => {
    const entries = Object.values(daySummary);
    const spendingDays = entries.filter((d) => d.expenseMinor > 0);
    const totalExpense = spendingDays.reduce((sum, d) => sum + d.expenseMinor, 0);
    const totalIncome = entries.reduce((sum, d) => sum + d.incomeMinor, 0);
    return {
      monthlyTotalExpenseMinor: totalExpense,
      monthlyTotalIncomeMinor: totalIncome,
      monthlyDailyAverageMinor:
        spendingDays.length > 0 ? Math.round(totalExpense / spendingDays.length) : 0,
    };
  }, [daySummary]);

  const groups = useMemo(() => {
    const allGroups = groupTransactionsByDate(monthTransactions);
    if (!selectedDate) return allGroups;
    return allGroups.filter((g) => g.dateKey === selectedDate);
  }, [monthTransactions, selectedDate]);

  const handleSelectDate = (dateKey: string) => {
    setSelectedDate(dateKey);
    setLastSelectedDate(dateKey);
  };

  const handleMonthStep = (delta: number) => {
    const nextMonth = shiftMonth(month, delta);
    setMonth(nextMonth);
    if (nextMonth === todayKey.slice(0, 7)) {
      setSelectedDate(todayKey);
      setLastSelectedDate(todayKey);
    } else {
      const firstOfMonth = `${nextMonth}-01`;
      setSelectedDate(firstOfMonth);
      setLastSelectedDate(firstOfMonth);
    }
  };

  const formatAmt = (minor: number) =>
    privacyBlur ? `${symbol} ••••••` : formatMinorUnits(minor, currency);

  const monthlyNetMinor = monthlyTotalIncomeMinor - monthlyTotalExpenseMinor;
  const isAtToday =
    viewMode === 'month' &&
    month === todayKey.slice(0, 7) &&
    selectedDate === todayKey;

  return (
    <section aria-labelledby="calendar-heading" className="space-y-6">
      {/* 1. Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h1 id="calendar-heading" className="text-2xl font-semibold tracking-tight text-foreground sm:text-display">
            {viewMode === 'year' ? String(activeYear) : formatMonthLabel(month)}
          </h1>

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => handleMonthStep(viewMode === 'year' ? -12 : -1)}
              aria-label={viewMode === 'year' ? 'Previous year' : 'Previous month'}
              className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => handleMonthStep(viewMode === 'year' ? 12 : 1)}
              aria-label={viewMode === 'year' ? 'Next year' : 'Next month'}
              className="flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!isAtToday && (
            <button
              type="button"
              onClick={() => {
                setMonth(currentMonthString());
                setSelectedDate(todayKey);
                setLastSelectedDate(todayKey);
                setViewMode('month');
              }}
              className="h-8 rounded-full bg-surface px-3 text-xs font-medium text-foreground transition-colors hover:bg-surface-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
            >
              Today
            </button>
          )}

          <div
            role="tablist"
            aria-label="Calendar view"
            className="inline-flex items-center rounded-full bg-surface p-0.5"
          >
            {(['month', 'year'] as const).map((mode) => {
              const active = viewMode === mode;
              return (
                <button
                  key={mode}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => setViewMode(mode)}
                  className={`relative rounded-full px-3 py-1 text-xs font-medium capitalize transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${
                    active ? 'text-foreground' : 'text-muted hover:text-foreground'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="calendar-view-pill"
                      transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                      className="absolute inset-0 rounded-full bg-card shadow-sm"
                    />
                  )}
                  <span className="relative z-10">{mode}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {viewMode === 'year' ? (
        <CalendarYearGrid
          activeYear={activeYear}
          selectedMonth={month}
          yearSummary={yearSummary}
          currency={currency}
          privacyBlur={privacyBlur}
          isLoading={isYearLoading}
          onSelectMonth={(monthKey) => {
            setMonth(monthKey);
            setSelectedDate(
              monthKey === todayKey.slice(0, 7) ? todayKey : `${monthKey}-01`,
            );
            setLastSelectedDate(
              monthKey === todayKey.slice(0, 7) ? todayKey : `${monthKey}-01`,
            );
            setViewMode('month');
          }}
        />
      ) : (
        <div className="space-y-5">
          {/* 2. Compact Horizontal Financial Summary */}
          <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2 border-y border-subtle py-3.5">
            <div>
              <p className="text-[11px] font-medium text-muted">Monthly spent</p>
              <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-foreground sm:text-lg">
                {formatAmt(monthlyTotalExpenseMinor)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-muted">Daily average</p>
              <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-foreground sm:text-lg">
                {formatAmt(monthlyDailyAverageMinor)}
              </p>
            </div>
            {monthlyTotalIncomeMinor > 0 && (
              <>
                <div>
                  <p className="text-[11px] font-medium text-muted">Income</p>
                  <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-income sm:text-lg">
                    {privacyBlur
                      ? `${symbol} ••••••`
                      : `+${formatMinorUnits(monthlyTotalIncomeMinor, currency)}`}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-muted">Net cash flow</p>
                  <p
                    className={`mt-0.5 font-mono text-base font-semibold tabular-nums sm:text-lg ${
                      monthlyNetMinor >= 0 ? 'text-income' : 'text-expense'
                    }`}
                  >
                    {monthlyNetMinor > 0 && !privacyBlur ? '+' : ''}
                    {formatAmt(monthlyNetMinor)}
                  </p>
                </div>
              </>
            )}
          </div>

          {/* 3. Dominant Full-Width Calendar */}
          <CalendarMonthGrid
            cells={calendarCells}
            daySummary={daySummary}
            selectedDate={selectedDate}
            todayKey={todayKey}
            monthlyDailyAverageMinor={monthlyDailyAverageMinor}
            currency={currency}
            privacyBlur={privacyBlur}
            isLoading={isLoading}
            onSelectDate={handleSelectDate}
            formatDayHeading={formatDayHeading}
          />

          {/* 4. Compact Transaction Section Below */}
          <CalendarTimeline
            ledgerRef={ledgerRef}
            groups={groups}
            selectedDate={selectedDate}
            currency={currency}
            categoryMap={categoryMap}
            isLoading={isLoading}
            onShowFullMonth={() => setSelectedDate(null)}
            onBackToSelectedDay={() => setSelectedDate(lastSelectedDate)}
            hasSelectedDateMemory={Boolean(lastSelectedDate)}
            onEdit={(tx) => setEditingTx(tx)}
            onDelete={(id) => void handleDelete(id)}
            formatDayHeading={formatDayHeading}
          />
        </div>
      )}

      <QuickAddDrawer
        open={editingTx !== null}
        editingTransaction={editingTx}
        onClose={() => setEditingTx(null)}
      />
    </section>
  );
}
