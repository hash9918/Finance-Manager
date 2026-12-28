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
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { usePrivacy } from '../../contexts/usePrivacy';

interface HeroBentoProps {
  currency: CurrencyCode;
  transactions: Transaction[];
  categories: Category[];
  budgets: Budget[];
}

function MiniSparkline({
  values,
  stroke,
}: {
  values: number[];
  stroke: string;
}) {
  const width = 88;
  const height = 26;
  const max = Math.max(...values, 1);
  const points = values
    .map((v, i) => {
      const x = values.length === 1 ? width / 2 : (i / (values.length - 1)) * width;
      const y = height - 3 - (v / max) * (height - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      className="overflow-visible"
    >
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="2"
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
}: HeroBentoProps) {
  const { privacyBlur, togglePrivacyBlur } = usePrivacy();
  const symbol = CURRENCY_CONFIG[currency].symbol;

  const currentMonth = useMemo(
    () => toLocalDateKey(new Date().toISOString(), 'Asia/Kolkata').slice(0, 7),
    [],
  );

  const summary = useMemo(
    () => computeMonthlySpendingByCategory(transactions, currentMonth, 'Asia/Kolkata'),
    [transactions, currentMonth],
  );

  // Build 6-bucket sparklines for the current month in Asia/Kolkata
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
      const progress = computeBudgetProgress({ spentMinor: spent, limitMinor: budget.limitMinor });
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
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      {/* Minimal Balance Summary Card */}
      <div className="relative overflow-hidden rounded-3xl border border-subtle bg-card p-6 text-foreground shadow-sm dark:shadow-card-dark lg:col-span-2">
        <div className="relative z-10 flex h-full flex-col justify-between gap-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-muted">
                Net Balance · This Month
              </p>
              <p className="mt-2 font-mono text-3xl font-bold tracking-tight tabular-nums text-foreground sm:text-4xl">
                {maskAmount(summary.netMinor)}
              </p>
            </div>

            <button
              type="button"
              onClick={togglePrivacyBlur}
              aria-label={privacyBlur ? 'Show balances' : 'Hide balances'}
              title={privacyBlur ? 'Show balances' : 'Hide balances'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-subtle bg-surface/60 text-muted transition-colors hover:bg-surface hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              {privacyBlur ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex items-center justify-between rounded-2xl border border-subtle bg-surface/50 px-4 py-3">
              <div>
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                  <ArrowDownLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Income
                </p>
                <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                  {maskAmount(summary.totalIncomeMinor)}
                </p>
              </div>
              <MiniSparkline values={incomeSeries} stroke="#10B981" />
            </div>

            <div className="flex items-center justify-between rounded-2xl border border-subtle bg-surface/50 px-4 py-3">
              <div>
                <p className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  Expenses
                </p>
                <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                  {maskAmount(summary.totalExpenseMinor)}
                </p>
              </div>
              <MiniSparkline values={expenseSeries} stroke="#F43F5E" />
            </div>
          </div>
        </div>
      </div>

      {/* Budget Alerts Tile */}
      <div className="flex flex-col justify-between rounded-3xl border border-subtle bg-card p-5 shadow-sm dark:shadow-card-dark">
        <div>
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">
              Budget Alerts
            </h2>
            <span className="rounded-full bg-surface px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-muted">
              80%+
            </span>
          </div>

          {alertItems.length === 0 ? (
            <div className="mt-6 flex flex-col items-center justify-center text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-400">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              </span>
              <p className="mt-3 text-sm font-medium text-foreground">All on track</p>
              <p className="mt-1 text-xs text-muted">
                No categories have reached 80% of their limit this month.
              </p>
            </div>
          ) : (
            <ul className="mt-4 space-y-2.5">
              {alertItems.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-subtle bg-surface/50 px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <AlertTriangle
                      className={`h-3.5 w-3.5 shrink-0 ${
                        item.exceeded ? 'animate-pulse text-rose-400' : 'text-amber-400'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate text-xs font-medium text-foreground">
                      {item.name}
                    </span>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                      item.exceeded
                        ? 'bg-rose-500/15 text-rose-400'
                        : 'bg-amber-500/15 text-amber-400'
                    }`}
                  >
                    {item.percentage}%
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <Link
          to="/manage?tab=budgets"
          className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-xl border border-subtle bg-surface/60 py-2 text-xs font-medium text-foreground transition-colors hover:bg-surface"
        >
          <span>Manage Budgets</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
