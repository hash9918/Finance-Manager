import { useMemo } from 'react';
import {
  computeMonthlySpendingByCategory,
  getPeriodDateRange,
  toLocalDateKey,
} from '@finmanager/shared';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { HeroBento } from '../components/overview/HeroBento';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import { MoneyText } from '../components/ui/MoneyText';
import { Skeleton, SkeletonCard } from '../components/ui/Skeleton';
import { useAuth } from '../contexts/useAuth';
import { useBudgets } from '../hooks/useBudgets';
import { useCategories } from '../hooks/useCategories';
import { useTransactionsInRange } from '../hooks/useTransactions';

function shiftDateString(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function OverviewPage() {
  const { user } = useAuth();
  const currency = user?.defaultCurrency ?? 'INR';
  const { data: categories = [], isLoading: catsLoading } = useCategories();
  const { data: budgets = [], isLoading: budgetsLoading } = useBudgets();

  const currentMonth = useMemo(
    () => toLocalDateKey(new Date().toISOString(), 'Asia/Kolkata').slice(0, 7),
    [],
  );

  const monthRange = useMemo(() => {
    const bounds = getPeriodDateRange('this_month', new Date(), 'Asia/Kolkata');
    // Pad by ±1 day in UTC so IST midnight transactions are never clipped
    return {
      fromIso: `${shiftDateString(bounds.fromDate, -1)}T00:00:00.000Z`,
      toIso: `${shiftDateString(bounds.toDate, 1)}T23:59:59.999Z`,
    };
  }, []);

  const { data: allItems, isLoading: txLoading } = useTransactionsInRange(
    monthRange.fromIso,
    monthRange.toIso,
  );
  const isInitialLoading = catsLoading || budgetsLoading || txLoading;

  const categoryMap = useMemo(() => {
    const map = new Map<string, (typeof categories)[number]>();
    for (const c of categories) map.set(c.id, c);
    return map;
  }, [categories]);

  const currentMonthLabel = useMemo(() => {
    const [y, m] = currentMonth.split('-').map(Number);
    return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(
      new Date(y ?? 2026, (m ?? 1) - 1, 1),
    );
  }, [currentMonth]);

  const monthlySummary = useMemo(
    () => computeMonthlySpendingByCategory(allItems, currentMonth, 'Asia/Kolkata'),
    [allItems, currentMonth],
  );

  const topMonthlyCategories = useMemo(() => {
    const entries = Object.entries(monthlySummary.byCategory)
      .filter(([, amount]) => amount > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
    const total = Math.max(monthlySummary.totalExpenseMinor, 1);
    return entries.map(([catId, spentMinor]) => {
      const cat = categoryMap.get(catId);
      return {
        id: catId,
        name: cat?.name ?? 'Uncategorized',
        icon: cat?.icon ?? 'Tag',
        color: cat?.color ?? '#64748B',
        spentMinor,
        sharePct: Math.round((spentMinor / total) * 100),
      };
    });
  }, [monthlySummary, categoryMap]);

  return (
    <section aria-labelledby="overview-heading" className="space-y-6">
      <div>
        <h1 id="overview-heading" className="text-2xl font-semibold tracking-tight">
          Overview
        </h1>
        <p className="mt-1 text-sm text-muted">
          <span className="hidden lg:inline">
            Press{' '}
            <kbd className="rounded border border-subtle px-1 font-mono text-[11px]">N</kbd> or
            click{' '}
          </span>
          <span className="lg:hidden">Tap </span>
          <span className="font-semibold">+</span> to add a transaction.
        </p>
      </div>

      {/* Hero Bento Grid */}
      {isInitialLoading ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <SkeletonCard lines={2} className="lg:col-span-2" />
          <SkeletonCard lines={3} />
        </div>
      ) : (
        <HeroBento
          currency={currency}
          transactions={allItems}
          categories={categories}
          budgets={budgets}
        />
      )}

      {/* Monthly Spends Breakdown */}
      <div className="rounded-2xl border border-subtle bg-card p-5 shadow-sm dark:shadow-card-dark">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">
              Monthly Spends · {currentMonthLabel}
            </h2>
            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
              <span>Total spent this month:</span>
              {isInitialLoading ? (
                <Skeleton className="inline-block h-3.5 w-20" />
              ) : (
                <MoneyText
                  amountMinor={monthlySummary.totalExpenseMinor}
                  currency={currency}
                  type="expense"
                  className="font-semibold"
                />
              )}
            </div>
          </div>
          <Link
            to="/calendar"
            className="inline-flex items-center gap-1.5 rounded-xl border border-subtle bg-surface/60 px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <span>Detailed Overview</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        {isInitialLoading ? (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-subtle bg-surface/40 p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <Skeleton className="h-7 w-7 rounded-lg" />
                  <Skeleton className="h-3 w-8" />
                </div>
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-1.5 w-full rounded-full" />
              </div>
            ))}
          </div>
        ) : topMonthlyCategories.length === 0 ? (
          <p className="mt-4 text-xs text-muted">
            No expenses recorded for {currentMonthLabel} yet.
          </p>
        ) : (
          <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {topMonthlyCategories.map((item) => (
              <li
                key={item.id}
                className="rounded-xl border border-subtle bg-surface/40 p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-white"
                      style={{ backgroundColor: item.color }}
                    >
                      <CategoryIcon name={item.icon} className="h-3.5 w-3.5" />
                    </span>
                    <span className="truncate text-xs font-medium text-foreground">
                      {item.name}
                    </span>
                  </div>
                  <span className="font-mono text-[10px] tabular-nums text-muted">
                    {item.sharePct}%
                  </span>
                </div>
                <MoneyText
                  amountMinor={item.spentMinor}
                  currency={currency}
                  type="expense"
                  className="block text-sm font-semibold"
                />
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.max(4, item.sharePct))}%`,
                      backgroundColor: item.color,
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
