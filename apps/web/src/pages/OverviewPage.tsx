import { useMemo } from 'react';
import {
  computeMonthlySpendingByCategory,
  getPeriodDateRange,
  toLocalDateKey,
} from '@finmanager/shared';
import { ArrowRight, PieChart } from 'lucide-react';
import { Link } from 'react-router-dom';
import { HeroBento } from '../components/overview/HeroBento';
import { OverviewInsights } from '../components/overview/OverviewInsights';
import { RecentTransactions } from '../components/overview/RecentTransactions';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import { MoneyText } from '../components/ui/MoneyText';
import { Skeleton } from '../components/ui/Skeleton';
import { useAuth } from '../contexts/useAuth';
import { usePrivacy } from '../contexts/usePrivacy';
import { useBudgets } from '../hooks/useBudgets';
import { useCategories } from '../hooks/useCategories';
import { useTransactionsInRange } from '../hooks/useTransactions';

function shiftDateString(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 1, (d ?? 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function getPreviousMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 2026, (m ?? 1) - 2, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function OverviewPage() {
  const { user } = useAuth();
  const { privacyBlur } = usePrivacy();
  const currency = user?.defaultCurrency ?? 'INR';
  const { data: categories = [], isLoading: catsLoading } = useCategories();
  const { data: budgets = [], isLoading: budgetsLoading } = useBudgets();

  const currentMonth = useMemo(
    () => toLocalDateKey(new Date().toISOString(), 'Asia/Kolkata').slice(0, 7),
    [],
  );
  const previousMonth = useMemo(() => getPreviousMonthKey(currentMonth), [currentMonth]);

  // Fetch current month + previous month in a single Dexie query so MoM comparison
  // uses the exact same data source and shared calculation logic.
  const queryRange = useMemo(() => {
    const bounds = getPeriodDateRange('this_month', new Date(), 'Asia/Kolkata');
    const prevStart = `${previousMonth}-01`;
    return {
      fromIso: `${shiftDateString(prevStart, -1)}T00:00:00.000Z`,
      toIso: `${shiftDateString(bounds.toDate, 1)}T23:59:59.999Z`,
    };
  }, [previousMonth]);

  const { data: allItems, isLoading: txLoading } = useTransactionsInRange(
    queryRange.fromIso,
    queryRange.toIso,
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

  const prevMonthSummary = useMemo(
    () => computeMonthlySpendingByCategory(allItems, previousMonth, 'Asia/Kolkata'),
    [allItems, previousMonth],
  );

  const momExpensePct = useMemo(() => {
    if (prevMonthSummary.totalExpenseMinor <= 0) return null;
    return Math.round(
      ((monthlySummary.totalExpenseMinor - prevMonthSummary.totalExpenseMinor) /
        prevMonthSummary.totalExpenseMinor) *
        100,
    );
  }, [monthlySummary.totalExpenseMinor, prevMonthSummary.totalExpenseMinor]);

  const topMonthlyCategories = useMemo(() => {
    const entries = Object.entries(monthlySummary.byCategory)
      .filter(([, amount]) => amount > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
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
    <section aria-labelledby="overview-heading" className="space-y-5 sm:space-y-6">
      {/* A. Clean Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-3">
          <h1 id="overview-heading" className="text-2xl font-semibold tracking-tight text-foreground sm:text-display">
            Overview
          </h1>
          <span className="text-xs font-medium text-muted">{currentMonthLabel}</span>
        </div>
        <p className="hidden text-xs text-subtle lg:block">
          Press <kbd className="fm-kbd mx-0.5">N</kbd> to add transaction
        </p>
      </div>

      {/* B & E. Financial Summary + Compact Budget Status */}
      {isInitialLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-10 w-48" />
          <div className="grid grid-cols-1 gap-4 border-y border-subtle py-4 sm:grid-cols-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
          <Skeleton className="h-9 w-full rounded-xl" />
        </div>
      ) : (
        <HeroBento
          currency={currency}
          transactions={allItems}
          categories={categories}
          budgets={budgets}
          currentMonth={currentMonth}
          monthLabel={currentMonthLabel}
        />
      )}

      {/* C & D. Balanced 2-Column Main Grid: Spending Breakdown & Recent Activity */}
      <div className="grid grid-cols-1 gap-6 sm:gap-8 lg:grid-cols-2 lg:gap-10">
        {/* C. Spending Breakdown (flat compact horizontal rows) */}
        <div className="flex flex-col space-y-3">
          <div className="flex items-center justify-between gap-3 border-b border-subtle pb-2.5">
            <div>
              <h2 className="text-heading text-foreground">Spending breakdown</h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                {isInitialLoading ? (
                  <Skeleton className="h-3.5 w-24" />
                ) : (
                  <>
                    <span>Total:</span>
                    <MoneyText
                      amountMinor={monthlySummary.totalExpenseMinor}
                      currency={currency}
                      className="font-semibold text-foreground"
                    />
                    {momExpensePct !== null && (
                      <span
                        className={`font-mono text-[11px] font-medium tabular-nums ${
                          momExpensePct <= 0 ? 'text-income' : 'text-expense'
                        }`}
                      >
                        {privacyBlur
                          ? '••%'
                          : `${momExpensePct > 0 ? '+' : ''}${momExpensePct}% vs last mo`}
                      </span>
                    )}
                  </>
                )}
              </div>
            </div>
            <Link
              to="/analytics"
              className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-indigo-600 transition-colors hover:text-indigo-500 dark:text-indigo-400"
            >
              <span>Analytics</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          {isInitialLoading ? (
            <div className="space-y-3.5 py-1">
              {Array.from({ length: 5 }).map((_, idx) => (
                <div key={idx} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Skeleton className="h-3.5 w-28" />
                    <Skeleton className="h-3.5 w-16" />
                  </div>
                  <Skeleton className="h-1.5 w-full rounded-full" />
                </div>
              ))}
            </div>
          ) : topMonthlyCategories.length === 0 ? (
            <div className="flex items-center gap-3 rounded-xl bg-surface/40 px-4 py-6">
              <span className="fm-icon-container h-8 w-8">
                <PieChart className="h-4 w-4" aria-hidden="true" />
              </span>
              <div>
                <p className="text-xs font-medium text-foreground">No spending recorded</p>
                <p className="text-[11px] text-muted">
                  Expenses for {currentMonthLabel} will appear here by category.
                </p>
              </div>
            </div>
          ) : (
            <ul className="space-y-3 pt-0.5">
              {topMonthlyCategories.map((item) => (
                <li key={item.id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <span
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-white"
                        style={{ backgroundColor: item.color }}
                      >
                        <CategoryIcon name={item.icon} className="h-3.5 w-3.5" />
                      </span>
                      <span className="truncate text-[13px] font-medium text-foreground">
                        {item.name}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-baseline gap-2">
                      <MoneyText
                        amountMinor={item.spentMinor}
                        currency={currency}
                        className="text-[13px] font-semibold"
                      />
                      <span className="min-w-[2.25rem] text-right font-mono text-[11px] tabular-nums text-subtle">
                        {privacyBlur ? '••%' : `${item.sharePct}%`}
                      </span>
                    </div>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, Math.max(2, item.sharePct))}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* D. Recent Activity */}
        <RecentTransactions
          transactions={allItems}
          categories={categories}
          currency={currency}
          isLoading={isInitialLoading}
        />
      </div>

      {/* F. Financial Insights */}
      {!isInitialLoading && (
        <OverviewInsights
          transactions={allItems}
          categories={categories}
          currency={currency}
          currentMonth={currentMonth}
          currentExpenseMinor={monthlySummary.totalExpenseMinor}
          prevExpenseMinor={prevMonthSummary.totalExpenseMinor}
        />
      )}
    </section>
  );
}
