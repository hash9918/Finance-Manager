import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  aggregateCategoryBreakdown,
  aggregateDailyVelocity,
  aggregateMonthlyCashflow,
  aggregateYearOverYear,
  CURRENCY_CONFIG,
  filterTransactions,
  formatMinorUnits,
  getPeriodDateRange,
  type AnalyticsPeriodPreset,
} from '@finmanager/shared';
import { Flame, X } from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartTooltip } from '../components/analytics/ChartTooltip';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import { MoneyText } from '../components/ui/MoneyText';
import { Skeleton, SkeletonCard } from '../components/ui/Skeleton';
import { useAuth } from '../contexts/useAuth';
import { usePrivacy } from '../contexts/usePrivacy';
import { useCategories } from '../hooks/useCategories';
import { useTransactionsInRange } from '../hooks/useTransactions';

const PERIOD_OPTIONS: Array<{ id: AnalyticsPeriodPreset; label: string }> = [
  { id: 'this_month', label: 'This Month' },
  { id: 'last_3_months', label: 'Last 3 Months' },
  { id: 'financial_year', label: 'Financial Year' },
  { id: 'custom', label: 'Custom' },
];

function formatCompactAxis(minor: number, symbol: string): string {
  const major = minor / 100;
  if (major >= 1e7) return `${symbol}${(major / 1e7).toFixed(1)}Cr`;
  if (major >= 1e5) return `${symbol}${(major / 1e5).toFixed(1)}L`;
  if (major >= 1e3) return `${symbol}${(major / 1e3).toFixed(0)}k`;
  return `${symbol}${Math.round(major)}`;
}

export function AnalyticsPage() {
  const { user } = useAuth();
  const { privacyBlur } = usePrivacy();
  const currency = user?.defaultCurrency ?? 'INR';
  const symbol = CURRENCY_CONFIG[currency].symbol;

  const [preset, setPreset] = useState<AnalyticsPeriodPreset>('this_month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);

  const bounds = useMemo(
    () =>
      getPeriodDateRange(preset, new Date(), 'Asia/Kolkata', {
        fromDate: customFrom || undefined,
        toDate: customTo || undefined,
      }),
    [preset, customFrom, customTo],
  );

  // Pull a 2-year window (padded by ±1 day for Asia/Kolkata midnight boundaries) so YoY works offline
  const yoyStartYear = Number(bounds.toDate.slice(0, 4)) - 1;
  const minYear = Math.min(yoyStartYear, Number(bounds.fromDate.slice(0, 4)));
  const endDateObj = new Date(`${bounds.toDate}T00:00:00.000Z`);
  endDateObj.setUTCDate(endDateObj.getUTCDate() + 1);
  const queryFromIso = `${minYear - 1}-12-31T00:00:00.000Z`;
  const queryToIso = `${endDateObj.toISOString().slice(0, 10)}T23:59:59.999Z`;

  const { data: categories = [] } = useCategories();
  const { data: allTransactions, isLoading } = useTransactionsInRange(queryFromIso, queryToIso);

  const categoryMap = useMemo(() => {
    const map = new Map<string, (typeof categories)[number]>();
    for (const c of categories) map.set(c.id, c);
    return map;
  }, [categories]);

  const breakdown = useMemo(
    () => aggregateCategoryBreakdown(allTransactions, bounds, 'Asia/Kolkata'),
    [allTransactions, bounds],
  );

  const cashflow = useMemo(
    () => aggregateMonthlyCashflow(allTransactions, bounds, 'Asia/Kolkata'),
    [allTransactions, bounds],
  );

  const referenceYear = Number(bounds.toDate.slice(0, 4)) || new Date().getFullYear();
  const yoy = useMemo(
    () => aggregateYearOverYear(allTransactions, referenceYear, 'Asia/Kolkata'),
    [allTransactions, referenceYear],
  );

  const velocity = useMemo(
    () => aggregateDailyVelocity(allTransactions, bounds, 'Asia/Kolkata'),
    [allTransactions, bounds],
  );

  const donutData = useMemo(
    () =>
      breakdown.items.map((item) => {
        const cat = categoryMap.get(item.categoryId);
        return {
          ...item,
          name: cat?.name ?? 'Category',
          color: cat?.color ?? '#6366F1',
        };
      }),
    [breakdown.items, categoryMap],
  );

  const filteredCategoryTxs = useMemo(() => {
    if (!selectedCategoryId) return [];
    return filterTransactions(allTransactions, {
      type: 'expense',
      categoryIds: [selectedCategoryId],
      fromDate: bounds.fromDate,
      toDate: bounds.toDate,
    }).slice(0, 25);
  }, [allTransactions, selectedCategoryId, bounds.fromDate, bounds.toDate]);

  const formatAmt = (minor: number) =>
    privacyBlur ? `${symbol} ••••••` : formatMinorUnits(minor, currency);

  return (
    <section aria-labelledby="analytics-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 id="analytics-heading" className="text-2xl font-semibold tracking-tight">
            Analytics
          </h1>
          <p className="mt-1 text-sm text-muted">
            Offline insights computed in <span className="font-mono text-xs">Asia/Kolkata</span>{' '}
            ({bounds.fromDate} → {bounds.toDate}).
          </p>
        </div>

        {/* Period selector with sliding pill indicator */}
        <div
          role="tablist"
          aria-label="Analytics period"
          className="flex flex-wrap items-center gap-1 rounded-xl border border-subtle bg-card p-1"
        >
          {PERIOD_OPTIONS.map((opt) => {
            const active = preset === opt.id;
            return (
              <button
                key={opt.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => {
                  setPreset(opt.id);
                  setSelectedCategoryId(null);
                }}
                className={`relative rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                  active ? 'text-foreground' : 'text-muted hover:text-foreground'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="analytics-period-pill"
                    transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                    className="absolute inset-0 rounded-lg border border-subtle bg-surface shadow-sm"
                  />
                )}
                <span className="relative z-10">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {preset === 'custom' && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-subtle bg-card p-4">
          <label className="flex items-center gap-2 text-xs text-muted">
            From
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="rounded-lg border border-subtle bg-surface/60 px-2.5 py-1.5 text-xs text-foreground"
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-muted">
            To
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="rounded-lg border border-subtle bg-surface/60 px-2.5 py-1.5 text-xs text-foreground"
            />
          </label>
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SkeletonCard lines={4} />
          <SkeletonCard lines={4} />
          <Skeleton className="h-64 w-full rounded-2xl lg:col-span-2" />
        </div>
      ) : (
        <>
          {/* Row 1: Category Donut + Monthly Income vs Expense */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Category Donut */}
            <div className="rounded-2xl border border-subtle bg-card p-5 shadow-sm dark:shadow-card-dark">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-foreground">Category Breakdown</h2>
                {selectedCategoryId && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryId(null)}
                    className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-[11px] text-muted hover:text-foreground"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                    Clear
                  </button>
                )}
              </div>

              {donutData.length === 0 ? (
                <div className="flex h-64 items-center justify-center text-center text-xs text-muted">
                  No expenses recorded for this period.
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
                  <div className="relative h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={donutData}
                          dataKey="amountMinor"
                          nameKey="name"
                          innerRadius={56}
                          outerRadius={84}
                          paddingAngle={3}
                          cornerRadius={8}
                          stroke="none"
                          onClick={(_data, index) => {
                            const clickedId = donutData[index]?.categoryId;
                            if (!clickedId) return;
                            setSelectedCategoryId((prev) =>
                              prev === clickedId ? null : clickedId,
                            );
                          }}
                          className="cursor-pointer outline-none"
                        >
                          {donutData.map((item) => (
                            <Cell
                              key={item.categoryId}
                              fill={item.color}
                              opacity={
                                selectedCategoryId === null || selectedCategoryId === item.categoryId
                                  ? 1
                                  : 0.35
                              }
                            />
                          ))}
                        </Pie>
                        <Tooltip content={<ChartTooltip currency={currency} />} />
                      </PieChart>
                    </ResponsiveContainer>

                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span className="text-[10px] uppercase tracking-wider text-muted">Total</span>
                      <span className="font-mono text-xs font-bold tabular-nums text-foreground">
                        {privacyBlur
                          ? `${symbol} ••••`
                          : formatCompactAxis(breakdown.totalExpenseMinor, symbol)}
                      </span>
                    </div>
                  </div>

                  <ul className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                    {donutData.map((item) => {
                      const active = selectedCategoryId === item.categoryId;
                      return (
                        <li key={item.categoryId}>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedCategoryId((prev) =>
                                prev === item.categoryId ? null : item.categoryId,
                              )
                            }
                            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-xs transition-colors ${
                              active ? 'bg-surface text-foreground' : 'hover:bg-surface/60'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{ backgroundColor: item.color }}
                              />
                              <span className="truncate text-foreground">{item.name}</span>
                            </span>
                            <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted">
                              {item.percentage}%
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {selectedCategoryId && (
                <div className="mt-4 border-t border-subtle pt-3">
                  <p className="mb-2 text-xs font-medium text-muted">
                    {categoryMap.get(selectedCategoryId)?.name ?? 'Category'} expenses (
                    {filteredCategoryTxs.length})
                  </p>
                  <ul className="max-h-48 space-y-1.5 overflow-y-auto">
                    {filteredCategoryTxs.map((tx) => {
                      const cat = categoryMap.get(tx.categoryId);
                      return (
                        <li
                          key={tx.id}
                          className="flex items-center justify-between gap-2 rounded-lg bg-surface/40 px-2.5 py-1.5 text-xs"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span
                              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-white"
                              style={{ backgroundColor: cat?.color ?? '#64748B' }}
                            >
                              <CategoryIcon name={cat?.icon ?? 'Tag'} className="h-3 w-3" />
                            </span>
                            <span className="truncate text-foreground">
                              {tx.description || cat?.name || 'Expense'}
                            </span>
                          </span>
                          <MoneyText
                            amountMinor={tx.amountMinor}
                            currency={currency}
                            type="expense"
                            showSign
                            className="text-[11px] font-semibold"
                          />
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>

            {/* Monthly Income vs Expense Grouped Bar Chart */}
            <div className="rounded-2xl border border-subtle bg-card p-5 shadow-sm dark:shadow-card-dark">
              <h2 className="text-sm font-semibold text-foreground">Income vs Expense</h2>
              {cashflow.length === 0 ? (
                <div className="flex h-64 items-center justify-center text-xs text-muted">
                  No data for this period.
                </div>
              ) : (
                <div className="mt-4 h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={cashflow} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" vertical={false} />
                      <XAxis dataKey="monthKey" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                      <YAxis
                        tickFormatter={(v: number) =>
                          privacyBlur ? '••' : formatCompactAxis(v, symbol)
                        }
                        tick={{ fontSize: 11, fill: '#94A3B8' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        content={<ChartTooltip currency={currency} />}
                        cursor={{ fill: 'rgba(148, 163, 184, 0.08)', radius: 6 }}
                      />
                      <Bar dataKey="incomeMinor" name="Income" fill="#10B981" radius={[6, 6, 0, 0]} maxBarSize={28} />
                      <Bar dataKey="expenseMinor" name="Expense" fill="#F43F5E" radius={[6, 6, 0, 0]} maxBarSize={28} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Row 2: Daily Spending Velocity + Top 3 Peak Days */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="rounded-2xl border border-subtle bg-card p-5 shadow-sm dark:shadow-card-dark lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-foreground">Daily Spending Velocity</h2>
                <span className="font-mono text-xs tabular-nums text-muted">
                  Avg/day: {formatAmt(velocity.averageDailyMinor)}
                </span>
              </div>

              {velocity.points.length === 0 ? (
                <div className="flex h-60 items-center justify-center text-xs text-muted">
                  No spending data in this period.
                </div>
              ) : (
                <div className="mt-4 h-60">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={velocity.points}
                      margin={{ top: 10, right: 10, left: -12, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="velocityGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#6366F1" stopOpacity={0.45} />
                          <stop offset="95%" stopColor="#6366F1" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" vertical={false} />
                      <XAxis
                        dataKey="dateKey"
                        tickFormatter={(d: string) => d.slice(5)}
                        tick={{ fontSize: 11, fill: '#94A3B8' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(v: number) =>
                          privacyBlur ? '••' : formatCompactAxis(v, symbol)
                        }
                        tick={{ fontSize: 11, fill: '#94A3B8' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        content={<ChartTooltip currency={currency} />}
                        cursor={{
                          stroke: 'rgba(148, 163, 184, 0.35)',
                          strokeWidth: 1,
                          strokeDasharray: '4 4',
                        }}
                      />
                      <ReferenceLine
                        y={velocity.averageDailyMinor}
                        stroke="#F59E0B"
                        strokeDasharray="4 4"
                      />
                      <Area
                        type="monotone"
                        dataKey="expenseMinor"
                        name="Daily Spend"
                        stroke="#6366F1"
                        strokeWidth={2}
                        fill="url(#velocityGradient)"
                        dot={(dotProps: { cx?: number; cy?: number; payload?: { isPeak?: boolean }; index?: number }) => {
                          if (!dotProps.payload?.isPeak || dotProps.cx === undefined || dotProps.cy === undefined) {
                            return <g key={`dot-${dotProps.index ?? 0}`} />;
                          }
                          return (
                            <circle
                              key={`peak-${dotProps.index ?? 0}`}
                              cx={dotProps.cx}
                              cy={dotProps.cy}
                              r={5}
                              fill="#F43F5E"
                              stroke="#FFFFFF"
                              strokeWidth={2}
                            />
                          );
                        }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-subtle bg-card p-5 shadow-sm dark:shadow-card-dark">
              <div className="flex items-center gap-2">
                <Flame className="h-4 w-4 text-rose-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-foreground">Top 3 Peak Days</h2>
              </div>

              {velocity.topPeakDays.length === 0 ? (
                <p className="mt-6 text-center text-xs text-muted">No peak days yet.</p>
              ) : (
                <ul className="mt-4 space-y-2.5">
                  {velocity.topPeakDays.map((day, idx) => (
                    <li
                      key={day.dateKey}
                      className="flex items-center justify-between rounded-xl border border-subtle bg-surface/50 px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-rose-500/15 font-mono text-[11px] font-bold text-rose-400">
                          {idx + 1}
                        </span>
                        <span className="font-mono text-xs text-foreground">{day.dateKey}</span>
                      </div>
                      <span className="font-mono text-xs font-semibold tabular-nums text-expense">
                        {formatAmt(day.expenseMinor)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Row 3: Year-over-Year Line Chart */}
          <div className="rounded-2xl border border-subtle bg-card p-5 shadow-sm dark:shadow-card-dark">
            <h2 className="text-sm font-semibold text-foreground">
              Year-over-Year Spending ({referenceYear} vs {referenceYear - 1})
            </h2>
            <div className="mt-4 h-60">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={yoy} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" vertical={false} />
                  <XAxis dataKey="monthLabel" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                  <YAxis
                    tickFormatter={(v: number) =>
                      privacyBlur ? '••' : formatCompactAxis(v, symbol)
                    }
                    tick={{ fontSize: 11, fill: '#94A3B8' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    content={<ChartTooltip currency={currency} />}
                    cursor={{
                      stroke: 'rgba(148, 163, 184, 0.35)',
                      strokeWidth: 1,
                      strokeDasharray: '4 4',
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="currentYearMinor"
                    name={String(referenceYear)}
                    stroke="#6366F1"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="previousYearMinor"
                    name={String(referenceYear - 1)}
                    stroke="#94A3B8"
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

export default AnalyticsPage;
