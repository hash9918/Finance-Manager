import { useMemo } from 'react';
import {
  computeBudgetProgress,
  computeMonthlySpendingByCategory,
  CURRENCY_CONFIG,
  formatMinorUnits,
  resolveEffectiveBudgetsForMonth,
  toLocalDateKey,
  type Budget,
  type Category,
  type CurrencyCode,
  type Transaction,
} from '@finmanager/shared';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Eye,
  EyeOff,
  TrendingUp,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { usePrivacy } from '../../contexts/usePrivacy';

interface HeroBentoProps {
  currency: CurrencyCode;
  transactions: Transaction[];
  categories: Category[];
  budgets: Budget[];
  currentMonth: string;
  monthLabel: string;
}

function MiniSparkline({ values, stroke }: { values: number[]; stroke: string }) {
  const width = 64;
  const height = 20;
  const max = Math.max(...values, 1);
  const points = values
    .map((v, i) => {
      const x = values.length === 1 ? width / 2 : (i / (values.length - 1)) * width;
      const y = height - 2 - (v / max) * (height - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      className="shrink-0 overflow-visible opacity-80"
    >
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

export function HeroBento({
  currency,
  transactions,
  categories,
  budgets,
  currentMonth,
  monthLabel,
}: HeroBentoProps) {
  const { privacyBlur, togglePrivacyBlur } = usePrivacy();
  const symbol = CURRENCY_CONFIG[currency].symbol;

  const summary = useMemo(
    () => computeMonthlySpendingByCategory(transactions, currentMonth, 'Asia/Kolkata'),
    [transactions, currentMonth],
  );

  const savingsRate = useMemo(() => {
    if (summary.totalIncomeMinor <= 0) return null;
    return Math.round(
      ((summary.totalIncomeMinor - summary.totalExpenseMinor) / summary.totalIncomeMinor) * 100,
    );
  }, [summary.totalIncomeMinor, summary.totalExpenseMinor]);

  const { incomeSeries, expenseSeries } = useMemo(() => {
    const inc = [0, 0, 0, 0, 0, 0];
    const exp = [0, 0, 0, 0, 0, 0];
    for (const tx of transactions) {
      if (tx.deletedAt !== null) continue;
      const dateKey = toLocalDateKey(tx.occurredAt, 'Asia/Kolkata');
      if (!dateKey.startsWith(currentMonth)) continue;
      const day = Number(dateKey.slice(8, 10)) || 1;
      const bucket = Math.min(5, Math.floor((day - 1) / 5));
      if (tx.type === 'income') {
        inc[bucket] = (inc[bucket] ?? 0) + tx.amountMinor;
      } else {
        exp[bucket] = (exp[bucket] ?? 0) + tx.amountMinor;
      }
    }
    return { incomeSeries: inc, expenseSeries: exp };
  }, [transactions, currentMonth]);

  const alertItems = useMemo(() => {
    const effective = resolveEffectiveBudgetsForMonth(budgets, currentMonth);
    const list: Array<{
      id: string;
      name: string;
      percentage: number;
      exceeded: boolean;
    }> = [];

    for (const [catId, budget] of effective.byCategory.entries()) {
      const spent = summary.byCategory[catId] ?? 0;
      const progress = computeBudgetProgress({
        spentMinor: spent,
        limitMinor: budget.limitMinor,
      });
      if (progress.percentage >= 80) {
        const cat = categories.find((c) => c.id === catId);
        list.push({
          id: budget.id,
          name: cat?.name ?? 'Category',
          percentage: Math.round(progress.percentage),
          exceeded: progress.threshold === 'exceeded',
        });
      }
    }

    return list.sort((a, b) => b.percentage - a.percentage).slice(0, 4);
  }, [budgets, categories, currentMonth, summary.byCategory]);

  const maskAmount = (minor: number, showSign = false) => {
    if (privacyBlur) return `${symbol} ••••••`;
    const sign = showSign && minor > 0 ? '+' : minor < 0 ? '-' : '';
    return `${sign}${formatMinorUnits(Math.abs(minor), currency)}`;
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Primary Net Balance */}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs font-medium text-muted">Net balance · {monthLabel}</p>
            {savingsRate !== null && (
              <span
                className={`fm-badge tabular-nums ${
                  savingsRate >= 0
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                }`}
              >
                <TrendingUp className="h-3 w-3" aria-hidden="true" />
                {privacyBlur ? '••%' : `${savingsRate}% saved`}
              </span>
            )}
          </div>
          <p
            className={`mt-1.5 font-mono text-3xl font-semibold tracking-tight tabular-nums text-foreground sm:text-4xl ${
              privacyBlur ? 'select-none' : ''
            }`}
          >
            {maskAmount(summary.netMinor)}
          </p>
        </div>

        <button
          type="button"
          onClick={togglePrivacyBlur}
          aria-label={privacyBlur ? 'Show balances' : 'Hide balances'}
          title={privacyBlur ? 'Show balances' : 'Hide balances'}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
        >
          {privacyBlur ? (
            <EyeOff className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Eye className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Compact Horizontal Metrics Strip */}
      <div className="grid grid-cols-1 gap-3 border-y border-subtle py-3 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-subtle sm:py-3.5">
        <div className="flex min-w-0 items-center justify-between gap-3 sm:pr-6">
          <div className="min-w-0 flex-1">
            <p className="inline-flex items-center gap-1 text-[11px] font-medium text-muted">
              <ArrowDownLeft className="h-3 w-3 shrink-0 text-income" aria-hidden="true" />
              Income
            </p>
            <p className="mt-0.5 truncate font-mono text-base font-semibold tabular-nums text-foreground">
              {maskAmount(summary.totalIncomeMinor)}
            </p>
          </div>
          <MiniSparkline values={incomeSeries} stroke="#10B981" />
        </div>

        <div className="flex min-w-0 items-center justify-between gap-3 sm:px-6">
          <div className="min-w-0 flex-1">
            <p className="inline-flex items-center gap-1 text-[11px] font-medium text-muted">
              <ArrowUpRight className="h-3 w-3 shrink-0 text-expense" aria-hidden="true" />
              Expenses
            </p>
            <p className="mt-0.5 truncate font-mono text-base font-semibold tabular-nums text-foreground">
              {maskAmount(summary.totalExpenseMinor)}
            </p>
          </div>
          <MiniSparkline values={expenseSeries} stroke="#F43F5E" />
        </div>

        <div className="flex min-w-0 items-center justify-between gap-3 sm:pl-6">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-medium text-muted">Net cash flow</p>
            <p
              className={`mt-0.5 truncate font-mono text-base font-semibold tabular-nums ${
                summary.netMinor >= 0 ? 'text-income' : 'text-expense'
              }`}
            >
              {maskAmount(summary.netMinor, true)}
            </p>
          </div>
        </div>
      </div>

      {/* Compact Non-Dominating Budget Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface/50 px-3.5 py-2.5">
        {alertItems.length === 0 ? (
          <div className="flex items-center gap-2 text-xs text-muted">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-income" aria-hidden="true" />
            <span>
              <strong className="font-medium text-foreground">Budgets on track</strong> — no
              categories near their monthly limit.
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
              <AlertTriangle className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
              Budget alerts:
            </span>
            {alertItems.map((item) => (
              <span
                key={item.id}
                className={`fm-badge font-mono tabular-nums ${
                  item.exceeded
                    ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400'
                    : 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
                }`}
              >
                {item.name} · {privacyBlur ? '••%' : `${item.percentage}%`}
              </span>
            ))}
          </div>
        )}

        <Link
          to="/manage?tab=budgets"
          className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-indigo-600 transition-colors hover:text-indigo-500 dark:text-indigo-400"
        >
          <span>Manage budgets</span>
          <ArrowRight className="h-3 w-3" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
