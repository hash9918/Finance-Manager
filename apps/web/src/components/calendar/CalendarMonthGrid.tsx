import { CURRENCY_CONFIG, type CurrencyCode } from '@finmanager/shared';
import { Skeleton } from '../ui/Skeleton';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

interface CalendarCell {
  dateKey: string;
  day: number;
}

interface DaySummaryItem {
  expenseMinor: number;
  incomeMinor: number;
  hasExpense: boolean;
  hasIncome: boolean;
}

interface CalendarMonthGridProps {
  cells: Array<CalendarCell | null>;
  daySummary: Record<string, DaySummaryItem>;
  selectedDate: string | null;
  todayKey: string;
  monthlyDailyAverageMinor: number;
  currency: CurrencyCode;
  privacyBlur: boolean;
  isLoading: boolean;
  onSelectDate: (dateKey: string) => void;
  formatDayHeading: (dateKey: string) => string;
}

function formatCompactMinor(minor: number, symbol: string): string {
  const major = Math.round(minor / 100);
  if (major >= 100000) return `${symbol}${(major / 100000).toFixed(1)}L`;
  if (major >= 1000) return `${symbol}${(major / 1000).toFixed(1)}k`;
  return `${symbol}${major}`;
}

function getIntensityAccent(ratio: number): {
  bar: string;
  dot: string;
  text: string;
} {
  if (ratio >= 1.35) {
    return {
      bar: 'bg-rose-500/80',
      dot: 'bg-rose-500',
      text: 'text-rose-600 dark:text-rose-400',
    };
  }
  if (ratio >= 0.85) {
    return {
      bar: 'bg-amber-500/80',
      dot: 'bg-amber-500',
      text: 'text-amber-600 dark:text-amber-400',
    };
  }
  return {
    bar: 'bg-emerald-500/80',
    dot: 'bg-emerald-500',
    text: 'text-emerald-600 dark:text-emerald-400',
  };
}

function getIntensityBarWidth(ratio: number): string {
  if (ratio <= 0) return '0%';
  return `${Math.min(100, Math.max(20, Math.round(ratio * 55)))}%`;
}

export function CalendarMonthGrid({
  cells,
  daySummary,
  selectedDate,
  todayKey,
  monthlyDailyAverageMinor,
  currency,
  privacyBlur,
  isLoading,
  onSelectDate,
  formatDayHeading,
}: CalendarMonthGridProps) {
  const symbol = CURRENCY_CONFIG[currency].symbol;

  return (
    <div className="space-y-3">
      {/* Weekday header row */}
      <div className="grid grid-cols-7 gap-1.5 text-center text-xs font-medium text-muted sm:gap-2.5 sm:text-left sm:px-1">
        {WEEKDAYS.map((day) => (
          <div key={day} className="py-1.5 sm:px-2">
            <span className="sm:hidden">{day.slice(0, 1)}</span>
            <span className="hidden sm:inline">{day}</span>
          </div>
        ))}
      </div>

      {/* Dominant 7-column calendar grid */}
      {isLoading ? (
        <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
          {Array.from({ length: 35 }).map((_, idx) => (
            <Skeleton key={idx} className="h-12 w-full rounded-xl sm:h-16 lg:h-[68px]" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
          {cells.map((cell, idx) => {
            if (!cell) {
              return (
                <div
                  key={`empty-${idx}`}
                  aria-hidden="true"
                  className="h-12 sm:h-16 lg:h-[68px]"
                />
              );
            }

            const summary = daySummary[cell.dateKey];
            const isSelected = selectedDate === cell.dateKey;
            const isToday = cell.dateKey === todayKey;
            const expenseMinor = summary?.expenseMinor ?? 0;
            const incomeMinor = summary?.incomeMinor ?? 0;
            const ratio =
              monthlyDailyAverageMinor > 0 && expenseMinor > 0
                ? expenseMinor / monthlyDailyAverageMinor
                : 0;
            const accent = getIntensityAccent(ratio);
            const hasExpense = Boolean(summary?.hasExpense && expenseMinor > 0);
            const hasIncome = Boolean(summary?.hasIncome && incomeMinor > 0);

            return (
              <button
                key={cell.dateKey}
                type="button"
                onClick={() => onSelectDate(cell.dateKey)}
                aria-pressed={isSelected}
                aria-label={
                  expenseMinor > 0 && monthlyDailyAverageMinor > 0
                    ? `${formatDayHeading(cell.dateKey)}: spent ${formatCompactMinor(expenseMinor, symbol)}, ${Math.round(ratio * 100)}% of monthly average`
                    : formatDayHeading(cell.dateKey)
                }
                className={`group relative flex h-12 flex-col items-center justify-between rounded-xl p-1 text-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 sm:h-16 sm:items-stretch sm:p-1.5 sm:text-left lg:h-[68px] lg:p-2 ${isSelected
                    ? 'bg-indigo-500/12 ring-1 ring-indigo-500/65'
                    : isToday
                      ? 'bg-surface/70 ring-1 ring-subtle hover:bg-surface'
                      : 'bg-surface/35 hover:bg-surface/75'
                  }`}
              >
                {/* Top row: prominent date number + today/income indicator */}
                <div className="flex w-full items-center justify-center sm:justify-between">
                  <span
                    className={`inline-flex items-center justify-center tabular-nums leading-none ${isToday && !isSelected
                        ? 'h-5 w-5 rounded-full bg-indigo-600 text-[11px] font-semibold text-white dark:bg-indigo-500 sm:h-6 sm:w-6 sm:text-xs'
                        : isSelected
                          ? 'text-xs font-bold text-indigo-600 dark:text-indigo-400 sm:text-sm lg:text-base'
                          : 'text-xs font-semibold text-foreground sm:text-sm lg:text-base'
                      }`}
                  >
                    {cell.day}
                  </span>

                  {/* Subtle income dot on desktop/tablet when date also has income */}
                  {hasIncome && (
                    <span
                      title="Income recorded"
                      className="hidden h-1.5 w-1.5 rounded-full bg-emerald-500 sm:inline-block"
                    />
                  )}
                </div>

                {/* Bottom row: spending amount + calm intensity bar */}
                <div className="flex w-full flex-col items-center gap-1 sm:items-start">
                  {hasExpense ? (
                    <>
                      <span
                        className={`hidden font-mono text-[11px] font-medium leading-none tabular-nums sm:inline lg:text-xs ${isSelected ? 'text-foreground' : accent.text
                          }`}
                      >
                        {privacyBlur ? `${symbol}••` : formatCompactMinor(expenseMinor, symbol)}
                      </span>
                      {/* Mobile compact indicator: tiny colored dot */}
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 rounded-full sm:hidden ${accent.dot}`}
                      />
                      {/* Desktop/tablet subtle horizontal intensity bar */}
                      <span
                        aria-hidden="true"
                        className="hidden h-1 w-full overflow-hidden rounded-full bg-black/5 dark:bg-white/5 sm:block"
                      >
                        <span
                          className={`block h-full rounded-full ${accent.bar}`}
                          style={{ width: getIntensityBarWidth(ratio) }}
                        />
                      </span>
                    </>
                  ) : hasIncome ? (
                    <>
                      <span className="hidden font-mono text-[11px] font-medium leading-none tabular-nums text-income sm:inline lg:text-xs">
                        {privacyBlur ? `${symbol}••` : `+${formatCompactMinor(incomeMinor, symbol)}`}
                      </span>
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full bg-emerald-500 sm:hidden"
                      />
                    </>
                  ) : null}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Calm inline legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-muted">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            Low spend
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            Average
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            High spend
          </span>
        </div>
        <span className="hidden text-[11px] text-subtle sm:inline">
          Click any date to inspect its transactions below
        </span>
      </div>
    </div>
  );
}
