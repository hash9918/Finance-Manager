import { useMemo } from 'react';
import {
  toLocalDateKey,
  type Category,
  type CurrencyCode,
  type Transaction,
} from '@finmanager/shared';
import { Calendar, Flame, TrendingDown, TrendingUp } from 'lucide-react';
import { usePrivacy } from '../../contexts/usePrivacy';
import { MoneyText } from '../ui/MoneyText';

interface OverviewInsightsProps {
  transactions: Transaction[];
  categories: Category[];
  currency: CurrencyCode;
  currentMonth: string;
  currentExpenseMinor: number;
  prevExpenseMinor: number;
}

export function OverviewInsights({
  transactions,
  categories,
  currency,
  currentMonth,
  currentExpenseMinor,
  prevExpenseMinor,
}: OverviewInsightsProps) {
  const { privacyBlur } = usePrivacy();

  const insights = useMemo(() => {
    const activeExpenses = transactions.filter(
      (tx) =>
        tx.deletedAt === null &&
        tx.type === 'expense' &&
        toLocalDateKey(tx.occurredAt, 'Asia/Kolkata').startsWith(currentMonth),
    );

    if (activeExpenses.length === 0) return null;

    const byCategory = new Map<string, number>();
    const byDay = new Map<string, number>();

    for (const tx of activeExpenses) {
      byCategory.set(tx.categoryId, (byCategory.get(tx.categoryId) ?? 0) + tx.amountMinor);
      const dayKey = toLocalDateKey(tx.occurredAt, 'Asia/Kolkata');
      byDay.set(dayKey, (byDay.get(dayKey) ?? 0) + tx.amountMinor);
    }

    const topCategoryEntry = Array.from(byCategory.entries()).sort((a, b) => b[1] - a[1])[0];
    const topCategory = topCategoryEntry
      ? {
          name: categories.find((c) => c.id === topCategoryEntry[0])?.name ?? 'Uncategorized',
          amountMinor: topCategoryEntry[1],
        }
      : null;

    const highestDayEntry = Array.from(byDay.entries()).sort((a, b) => b[1] - a[1])[0];
    const highestDay = highestDayEntry
      ? {
          label: new Intl.DateTimeFormat('en-IN', {
            day: 'numeric',
            month: 'short',
            timeZone: 'UTC',
          }).format(new Date(`${highestDayEntry[0]}T00:00:00Z`)),
          amountMinor: highestDayEntry[1],
        }
      : null;

    const todayKey = toLocalDateKey(new Date().toISOString(), 'Asia/Kolkata');
    const elapsedDays = todayKey.startsWith(currentMonth)
      ? Math.max(1, Number(todayKey.slice(8, 10)) || 1)
      : Math.max(1, byDay.size);
    const dailyAvgMinor = Math.round(currentExpenseMinor / elapsedDays);

    const momDeltaPct =
      prevExpenseMinor > 0
        ? Math.round(((currentExpenseMinor - prevExpenseMinor) / prevExpenseMinor) * 100)
        : null;

    return {
      topCategory,
      highestDay,
      dailyAvgMinor,
      momDeltaPct,
    };
  }, [transactions, categories, currentMonth, currentExpenseMinor, prevExpenseMinor]);

  if (!insights) return null;

  return (
    <div className="space-y-3 border-t border-subtle pt-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-heading text-foreground">Insights</h2>
        <span className="text-xs text-muted">This month</span>
      </div>

      <div className="grid grid-cols-2 gap-y-4 sm:grid-cols-4 sm:gap-y-0 sm:divide-x sm:divide-subtle">
        {insights.topCategory && (
          <div className="min-w-0 pr-3 sm:pr-5">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted">
              <Flame className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
              Top category
            </p>
            <p className="mt-1 truncate text-sm font-semibold text-foreground">
              {insights.topCategory.name}
            </p>
            <MoneyText
              amountMinor={insights.topCategory.amountMinor}
              currency={currency}
              className="mt-0.5 block text-xs text-muted"
            />
          </div>
        )}

        <div className="min-w-0 pl-3 sm:px-5">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted">
            <Calendar className="h-3.5 w-3.5 text-info" aria-hidden="true" />
            Daily average
          </p>
          <MoneyText
            amountMinor={insights.dailyAvgMinor}
            currency={currency}
            className="mt-1 block text-sm font-semibold"
          />
          <p className="mt-0.5 text-[11px] text-subtle">Spend per day</p>
        </div>

        {insights.highestDay && (
          <div className="min-w-0 pr-3 sm:px-5">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted">
              <TrendingUp className="h-3.5 w-3.5 text-expense" aria-hidden="true" />
              Highest day
            </p>
            <MoneyText
              amountMinor={insights.highestDay.amountMinor}
              currency={currency}
              className="mt-1 block text-sm font-semibold"
            />
            <p className="mt-0.5 text-[11px] text-subtle">{insights.highestDay.label}</p>
          </div>
        )}

        <div className="min-w-0 pl-3 sm:pl-5">
          <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted">
            {insights.momDeltaPct !== null && insights.momDeltaPct <= 0 ? (
              <TrendingDown className="h-3.5 w-3.5 text-income" aria-hidden="true" />
            ) : (
              <TrendingUp className="h-3.5 w-3.5 text-expense" aria-hidden="true" />
            )}
            vs last month
          </p>
          {insights.momDeltaPct === null ? (
            <>
              <p className="mt-1 text-sm font-semibold text-foreground">—</p>
              <p className="mt-0.5 text-[11px] text-subtle">Not enough prior data</p>
            </>
          ) : (
            <>
              <p
                className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                  insights.momDeltaPct <= 0 ? 'text-income' : 'text-expense'
                }`}
              >
                {privacyBlur
                  ? '••%'
                  : `${insights.momDeltaPct > 0 ? '+' : ''}${insights.momDeltaPct}%`}
              </p>
              <p className="mt-0.5 text-[11px] text-subtle">
                {insights.momDeltaPct <= 0 ? 'Lower spending' : 'Higher spending'}
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
