import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  computeBudgetProgress,
  computeMonthlySpendingByCategory,
  CURRENCY_CONFIG,
  formatMinorUnits,
  resolveEffectiveBudgetsForMonth,
  type Budget,
  type BudgetThreshold,
} from '@finmanager/shared';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
} from 'lucide-react';
import { BudgetSheet } from '../components/budgets/BudgetSheet';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import { SkeletonCard } from '../components/ui/Skeleton';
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

const THRESHOLD_STYLES: Record<
  BudgetThreshold,
  { bar: string; badge: string }
> = {
  ok: {
    bar: 'bg-emerald-500',
    badge: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  },
  warning: {
    bar: 'bg-amber-500',
    badge: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  },
  exceeded: {
    bar: 'bg-rose-500',
    badge: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
  },
};

export function BudgetsPage() {
  const { user } = useAuth();
  const { privacyBlur } = usePrivacy();
  const currency = user?.defaultCurrency ?? 'INR';
  const symbol = CURRENCY_CONFIG[currency].symbol;

  const [month, setMonth] = useState<string>(currentMonthString);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null);
  const [defaultCategoryId, setDefaultCategoryId] = useState<string | null>(null);

  const { data: categories = [] } = useCategories();
  const { data: budgets = [], isLoading: budgetsLoading } = useBudgets();
  const monthRange = useMemo(() => {
    const [y, m] = month.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y ?? 2026, m ?? 1, 0)).getUTCDate();
    const startStr = `${month}-01`;
    const endStr = `${month}-${String(lastDay).padStart(2, '0')}`;
    return {
      fromIso: `${shiftDateString(startStr, -1)}T00:00:00.000Z`,
      toIso: `${shiftDateString(endStr, 1)}T23:59:59.999Z`,
    };
  }, [month]);

  const { data: monthTxs, isLoading: txLoading } = useTransactionsInRange(
    monthRange.fromIso,
    monthRange.toIso,
  );

  const isLoading = budgetsLoading || txLoading;

  const spending = useMemo(
    () => computeMonthlySpendingByCategory(monthTxs, month, 'Asia/Kolkata'),
    [monthTxs, month],
  );

  const effective = useMemo(
    () => resolveEffectiveBudgetsForMonth(budgets, month),
    [budgets, month],
  );

  const categoryCards = useMemo(() => {
    const items: Array<{
      budget: Budget;
      categoryName: string;
      categoryIcon: string;
      categoryColor: string;
      progress: ReturnType<typeof computeBudgetProgress>;
    }> = [];

    for (const [catId, budget] of effective.byCategory.entries()) {
      const cat = categories.find((c) => c.id === catId);
      const spentMinor = spending.byCategory[catId] ?? 0;
      items.push({
        budget,
        categoryName: cat?.name ?? 'Category',
        categoryIcon: cat?.icon ?? 'Tag',
        categoryColor: cat?.color ?? '#64748B',
        progress: computeBudgetProgress({
          spentMinor,
          limitMinor: budget.limitMinor,
        }),
      });
    }

    return items.sort((a, b) => b.progress.percentage - a.progress.percentage);
  }, [effective.byCategory, categories, spending.byCategory]);

  const overallProgress = effective.overall
    ? computeBudgetProgress({
        spentMinor: spending.totalExpenseMinor,
        limitMinor: effective.overall.limitMinor,
      })
    : null;

  const formatAmt = (minor: number) =>
    privacyBlur ? `${symbol} ••••••` : formatMinorUnits(minor, currency);

  const renderRemainingLabel = (spentMinor: number, limitMinor: number) => {
    const diff = limitMinor - spentMinor;
    if (diff >= 0) {
      return (
        <span className="font-mono text-xs tabular-nums text-muted">
          {formatAmt(diff)} remaining
        </span>
      );
    }
    return (
      <span className="font-mono text-xs tabular-nums text-expense">
        Over by {formatAmt(Math.abs(diff))}
      </span>
    );
  };

  const openCreate = (catId: string | null = null) => {
    setEditingBudget(null);
    setDefaultCategoryId(catId);
    setSheetOpen(true);
  };

  const openEdit = (budget: Budget) => {
    setEditingBudget(budget);
    setDefaultCategoryId(budget.categoryId);
    setSheetOpen(true);
  };

  return (
    <div aria-labelledby="budgets-heading" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="budgets-heading" className="text-heading text-foreground">
            Monthly budgets
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            Limits tracked live from your offline ledger.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 rounded-control border border-subtle bg-card px-1.5 py-0.5">
            <button
              type="button"
              onClick={() => setMonth((m) => shiftMonth(m, -1))}
              aria-label="Previous month"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-muted hover:bg-surface hover:text-foreground"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="min-w-[104px] text-center text-xs font-medium text-foreground sm:min-w-[116px]">
              {formatMonthLabel(month)}
            </span>
            <button
              type="button"
              onClick={() => setMonth((m) => shiftMonth(m, 1))}
              aria-label="Next month"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-muted hover:bg-surface hover:text-foreground"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => openCreate(null)}
            className="fm-btn-primary h-8 px-3 text-xs"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add budget
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-4">
          <SkeletonCard lines={2} />
          <SkeletonCard lines={1} />
          <SkeletonCard lines={1} />
        </div>
      ) : (
        <>
          {/* Overall monthly budget card */}
          <div className="fm-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-label text-muted">Overall monthly budget</p>
                {effective.overall && overallProgress ? (
                  <>
                    <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-foreground">
                      {formatAmt(overallProgress.spentMinor)}{' '}
                      <span className="text-sm font-normal text-muted">
                        / {formatAmt(overallProgress.limitMinor)}
                      </span>
                    </p>
                    <p className="mt-1">
                      {renderRemainingLabel(
                        overallProgress.spentMinor,
                        overallProgress.limitMinor,
                      )}
                    </p>
                  </>
                ) : (
                  <p className="mt-1.5 text-sm text-muted">
                    No overall limit set. Spent:{' '}
                    <span className="font-mono tabular-nums text-foreground">
                      {formatAmt(spending.totalExpenseMinor)}
                    </span>
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                {overallProgress && (
                  <span
                    className={`fm-badge font-mono tabular-nums ${
                      THRESHOLD_STYLES[overallProgress.threshold].badge
                    }`}
                  >
                    {overallProgress.threshold === 'exceeded' && (
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    )}
                    {privacyBlur ? '••%' : `${Math.round(overallProgress.percentage)}%`}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() =>
                    effective.overall ? openEdit(effective.overall) : openCreate(null)
                  }
                  className="fm-btn-secondary h-8 px-2.5 text-xs"
                >
                  {effective.overall ? (
                    <>
                      <Pencil className="h-3 w-3" aria-hidden="true" />
                      Edit
                    </>
                  ) : (
                    'Set limit'
                  )}
                </button>
              </div>
            </div>

            {overallProgress && (
              <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-surface">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.min(overallProgress.percentage, 100)}%` }}
                  transition={{ type: 'spring', stiffness: 140, damping: 22 }}
                  className={`h-full rounded-full ${THRESHOLD_STYLES[overallProgress.threshold].bar}`}
                />
              </div>
            )}
          </div>

          {/* Per-category budget cards */}
          <div className="space-y-2.5">
            <h3 className="text-label text-muted">Category budgets</h3>

            {categoryCards.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-subtle bg-card/50 p-8 text-center">
                <p className="text-sm font-medium text-foreground">No category budgets yet</p>
                <p className="mt-1 text-xs text-muted">
                  Set limits for categories like Food, Commute, or Shopping to get alerts at 80%
                  and 100%.
                </p>
              </div>
            ) : (
              <div className="fm-card divide-y divide-subtle overflow-hidden">
                {categoryCards.map(({ budget, categoryName, categoryIcon, categoryColor, progress }) => {
                  const styles = THRESHOLD_STYLES[progress.threshold];
                  return (
                    <div key={budget.id} className="p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white"
                            style={{ backgroundColor: categoryColor }}
                          >
                            <CategoryIcon name={categoryIcon} className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-foreground">
                              {categoryName}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums text-muted">
                              <span>
                                {formatAmt(progress.spentMinor)} / {formatAmt(progress.limitMinor)}
                              </span>
                              <span aria-hidden="true">·</span>
                              {renderRemainingLabel(progress.spentMinor, progress.limitMinor)}
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className={`fm-badge font-mono tabular-nums ${styles.badge}`}>
                            {progress.threshold === 'exceeded' && (
                              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                            )}
                            {privacyBlur ? '••%' : `${Math.round(progress.percentage)}%`}
                          </span>
                          <button
                            type="button"
                            onClick={() => openEdit(budget)}
                            aria-label={`Edit ${categoryName} budget`}
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-surface hover:text-foreground"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-surface">
                        <motion.div
                          initial={{ width: 0 }}
                          animate={{ width: `${Math.min(progress.percentage, 100)}%` }}
                          transition={{ type: 'spring', stiffness: 140, damping: 22 }}
                          className={`h-full rounded-full ${styles.bar}`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      <BudgetSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        month={month}
        categories={categories}
        editingBudget={editingBudget}
        defaultCategoryId={defaultCategoryId}
      />
    </div>
  );
}
