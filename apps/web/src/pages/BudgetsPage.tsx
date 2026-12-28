import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  computeBudgetProgress,
  computeMonthlySpendingByCategory,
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
    badge: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  },
  warning: {
    bar: 'bg-amber-500',
    badge: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  },
  exceeded: {
    bar: 'bg-rose-500 animate-pulse',
    badge: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
  },
};

export function BudgetsPage() {
  const { user } = useAuth();
  const { privacyBlur } = usePrivacy();
  const currency = user?.defaultCurrency ?? 'INR';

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
    privacyBlur ? '₹ ••••' : formatMinorUnits(minor, currency);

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
    <section aria-labelledby="budgets-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 id="budgets-heading" className="text-2xl font-semibold tracking-tight">
            Budgets
          </h1>
          <p className="mt-1 text-sm text-muted">
            Monthly spending limits computed live from your local ledger.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-subtle bg-card px-2 py-1">
            <button
              type="button"
              onClick={() => setMonth((m) => shiftMonth(m, -1))}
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
              onClick={() => setMonth((m) => shiftMonth(m, 1))}
              aria-label="Next month"
              className="rounded-lg p-1 text-muted hover:bg-surface hover:text-foreground"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => openCreate(null)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-3.5 py-2 text-xs font-semibold text-white shadow-glow-brand hover:opacity-95"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add Budget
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
          <div className="rounded-2xl border border-subtle bg-card p-5 shadow-sm dark:shadow-card-dark">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-muted">
                  Overall Monthly Budget
                </p>
                {effective.overall && overallProgress ? (
                  <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-foreground">
                    {formatAmt(overallProgress.spentMinor)}{' '}
                    <span className="text-sm font-normal text-muted">
                      / {formatAmt(overallProgress.limitMinor)}
                    </span>
                  </p>
                ) : (
                  <p className="mt-1.5 text-sm text-muted">
                    No overall limit set yet. Total spent:{' '}
                    <span className="font-mono tabular-nums text-foreground">
                      {formatAmt(spending.totalExpenseMinor)}
                    </span>
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                {overallProgress && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums ${
                      THRESHOLD_STYLES[overallProgress.threshold].badge
                    }`}
                  >
                    {overallProgress.threshold === 'exceeded' && (
                      <AlertTriangle className="h-3 w-3 animate-pulse" aria-hidden="true" />
                    )}
                    {Math.round(overallProgress.percentage)}%
                  </span>
                )}
                <button
                  type="button"
                  onClick={() =>
                    effective.overall ? openEdit(effective.overall) : openCreate(null)
                  }
                  className="rounded-lg border border-subtle bg-surface/60 px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-surface"
                >
                  {effective.overall ? (
                    <span className="inline-flex items-center gap-1">
                      <Pencil className="h-3 w-3" aria-hidden="true" />
                      Edit
                    </span>
                  ) : (
                    'Set Limit'
                  )}
                </button>
              </div>
            </div>

            {overallProgress && (
              <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-surface">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.min(overallProgress.percentage, 100)}%` }}
                  transition={{ type: 'spring', stiffness: 120, damping: 20 }}
                  className={`h-full rounded-full ${THRESHOLD_STYLES[overallProgress.threshold].bar}`}
                />
              </div>
            )}
          </div>

          {/* Per-category horizontal budget cards */}
          <div className="space-y-3">
            <h2 className="text-xs font-medium uppercase tracking-wider text-muted">
              Category Budgets
            </h2>

            {categoryCards.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-subtle bg-card/60 p-8 text-center">
                <p className="text-sm font-medium text-foreground">No category budgets yet</p>
                <p className="mt-1 text-xs text-muted">
                  Set limits for categories like Food, Commute, or Shopping to get alerts at 80%
                  and 100%.
                </p>
              </div>
            ) : (
              categoryCards.map(({ budget, categoryName, categoryIcon, categoryColor, progress }) => {
                const styles = THRESHOLD_STYLES[progress.threshold];
                return (
                  <motion.div
                    key={budget.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-2xl border border-subtle bg-card p-4 shadow-sm dark:shadow-card-dark"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
                          style={{ backgroundColor: categoryColor }}
                        >
                          <CategoryIcon name={categoryIcon} className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {categoryName}
                          </p>
                          <p className="font-mono text-xs tabular-nums text-muted">
                            {formatAmt(progress.spentMinor)} / {formatAmt(progress.limitMinor)}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold tabular-nums ${styles.badge}`}
                        >
                          {progress.threshold === 'exceeded' && (
                            <AlertTriangle className="h-3 w-3 animate-pulse" aria-hidden="true" />
                          )}
                          {Math.round(progress.percentage)}%
                        </span>
                        <button
                          type="button"
                          onClick={() => openEdit(budget)}
                          aria-label={`Edit ${categoryName} budget`}
                          className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-foreground"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-surface">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${Math.min(progress.percentage, 100)}%` }}
                        transition={{ type: 'spring', stiffness: 120, damping: 20 }}
                        className={`h-full rounded-full ${styles.bar}`}
                      />
                    </div>
                  </motion.div>
                );
              })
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
    </section>
  );
}
