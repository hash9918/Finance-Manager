import { CURRENCY_CONFIG, formatMinorUnits, type CurrencyCode } from '@finmanager/shared';
import { Skeleton } from '../ui/Skeleton';

interface YearMonthItem {
  monthKey: string;
  label: string;
  incomeMinor: number;
  expenseMinor: number;
  count: number;
}

interface YearSummaryData {
  months: YearMonthItem[];
  totalExpenseMinor: number;
  totalIncomeMinor: number;
  netMinor: number;
  totalCount: number;
  avgMonthlyExpenseMinor: number;
}

interface CalendarYearGridProps {
  activeYear: number;
  selectedMonth: string;
  yearSummary: YearSummaryData;
  currency: CurrencyCode;
  privacyBlur: boolean;
  isLoading: boolean;
  onSelectMonth: (monthKey: string) => void;
}

function formatCompactMinor(minor: number, symbol: string): string {
  const major = Math.round(minor / 100);
  if (major >= 100000) return `${symbol}${(major / 100000).toFixed(1)}L`;
  if (major >= 1000) return `${symbol}${(major / 1000).toFixed(1)}k`;
  return `${symbol}${major}`;
}

function getBarColor(ratio: number): string {
  if (ratio >= 1.35) return 'bg-rose-500';
  if (ratio >= 0.85) return 'bg-amber-500';
  return 'bg-emerald-500';
}

export function CalendarYearGrid({
  activeYear,
  selectedMonth,
  yearSummary,
  currency,
  privacyBlur,
  isLoading,
  onSelectMonth,
}: CalendarYearGridProps) {
  const symbol = CURRENCY_CONFIG[currency].symbol;
  const formatAmt = (minor: number) =>
    privacyBlur ? `${symbol} ••••••` : formatMinorUnits(minor, currency);

  const maxExpense = Math.max(
    ...yearSummary.months.map((m) => m.expenseMinor),
    1,
  );

  return (
    <div className="space-y-6">
      {/* Flat inline summary row separated by hairlines */}
      <div className="grid grid-cols-2 gap-y-4 border-y border-subtle py-4 sm:grid-cols-4 sm:gap-y-0 sm:divide-x sm:divide-subtle">
        <div className="min-w-0 pr-3 sm:pr-5">
          <p className="text-[11px] font-medium text-muted">{activeYear} spent</p>
          <p className="mt-1 truncate font-mono text-base font-semibold tabular-nums text-expense sm:text-lg">
            {formatAmt(yearSummary.totalExpenseMinor)}
          </p>
        </div>
        <div className="min-w-0 pl-3 sm:px-5">
          <p className="text-[11px] font-medium text-muted">{activeYear} income</p>
          <p className="mt-1 truncate font-mono text-base font-semibold tabular-nums text-income sm:text-lg">
            {formatAmt(yearSummary.totalIncomeMinor)}
          </p>
        </div>
        <div className="min-w-0 pr-3 sm:px-5">
          <p className="text-[11px] font-medium text-muted">Net cash flow</p>
          <p
            className={`mt-1 truncate font-mono text-base font-semibold tabular-nums sm:text-lg ${
              yearSummary.netMinor >= 0 ? 'text-income' : 'text-expense'
            }`}
          >
            {yearSummary.netMinor > 0 && !privacyBlur ? '+' : ''}
            {formatAmt(yearSummary.netMinor)}
          </p>
        </div>
        <div className="min-w-0 pl-3 sm:pl-5">
          <p className="text-[11px] font-medium text-muted">Monthly avg</p>
          <p className="mt-1 truncate font-mono text-base font-semibold tabular-nums text-foreground sm:text-lg">
            {formatAmt(yearSummary.avgMonthlyExpenseMinor)}
          </p>
          <p className="mt-0.5 text-[11px] text-subtle">{yearSummary.totalCount} tx</p>
        </div>
      </div>

      {/* Breathable typographic 12-month matrix */}
      {isLoading ? (
        <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 12 }).map((_, idx) => (
            <Skeleton key={idx} className="h-16 w-full rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3 sm:gap-x-6 lg:grid-cols-4">
          {yearSummary.months.map((m) => {
            const ratio =
              yearSummary.avgMonthlyExpenseMinor > 0 && m.expenseMinor > 0
                ? m.expenseMinor / yearSummary.avgMonthlyExpenseMinor
                : 0;
            const barWidth =
              m.expenseMinor > 0
                ? Math.max(8, Math.round((m.expenseMinor / maxExpense) * 100))
                : 0;
            const isCurrent = m.monthKey === selectedMonth;

            return (
              <button
                key={m.monthKey}
                type="button"
                onClick={() => onSelectMonth(m.monthKey)}
                aria-label={`${m.label} ${activeYear}: spent ${formatCompactMinor(m.expenseMinor, symbol)}`}
                className={`group flex flex-col gap-2 rounded-xl px-3 py-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${
                  isCurrent ? 'bg-surface' : 'hover:bg-surface/60'
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span
                    className={`text-sm font-semibold ${
                      isCurrent ? 'text-indigo-600 dark:text-indigo-400' : 'text-foreground'
                    }`}
                  >
                    {m.label}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-subtle">
                    {m.count} tx
                  </span>
                </div>

                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-mono text-xs font-medium tabular-nums text-foreground">
                    {privacyBlur
                      ? `${symbol} ••••`
                      : m.expenseMinor > 0
                        ? formatCompactMinor(m.expenseMinor, symbol)
                        : '—'}
                  </span>
                  {m.incomeMinor > 0 && !privacyBlur && (
                    <span className="font-mono text-[10px] tabular-nums text-income">
                      +{formatCompactMinor(m.incomeMinor, symbol)}
                    </span>
                  )}
                </div>

                <div className="h-1 w-full overflow-hidden rounded-full bg-surface">
                  {barWidth > 0 && (
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${getBarColor(ratio)}`}
                      style={{ width: `${barWidth}%` }}
                    />
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
