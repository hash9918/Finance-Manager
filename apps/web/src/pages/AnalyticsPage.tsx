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
import {
  ArrowDownRight,
  ArrowUpRight,
  Flame,
  PiggyBank,
  Sparkles,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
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

const VIBRANT_PALETTE = [
  '#6366F1', // Indigo
  '#EC4899', // Pink
  '#10B981', // Emerald
  '#F59E0B', // Amber
  '#06B6D4', // Cyan
  '#F43F5E', // Rose
  '#14B8A6', // Teal
  '#F97316', // Orange
  '#3B82F6', // Blue
  '#8B5CF6', // Violet
] as const;

const PIE_GRADIENTS: Array<[string, string]> = [
  ['#F43F5E', '#FB7185'], // Rose
  ['#06B6D4', '#22D3EE'], // Cyan
  ['#F59E0B', '#FBBF24'], // Amber
  ['#10B981', '#34D399'], // Emerald
  ['#EC4899', '#F472B6'], // Pink
  ['#3B82F6', '#60A5FA'], // Blue
  ['#F97316', '#FB923C'], // Orange
  ['#14B8A6', '#2DD4BF'], // Teal
  ['#6366F1', '#818CF8'], // Indigo
  ['#8B5CF6', '#A78BFA'], // Violet
];

function formatCompactAxis(minor: number, symbol: string): string {
  const abs = Math.abs(minor);
  const sign = minor < 0 ? '-' : '';
  const major = abs / 100;
  if (major >= 1e7) return `${sign}${symbol}${(major / 1e7).toFixed(1)}Cr`;
  if (major >= 1e5) return `${sign}${symbol}${(major / 1e5).toFixed(1)}L`;
  if (major >= 1e3) return `${sign}${symbol}${(major / 1e3).toFixed(0)}k`;
  return `${sign}${symbol}${Math.round(major)}`;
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

  const cashflowWithNet = useMemo(
    () =>
      cashflow.map((row) => ({
        ...row,
        netMinor: row.incomeMinor - row.expenseMinor,
      })),
    [cashflow],
  );

  const periodTotals = useMemo(() => {
    let totalIncomeMinor = 0;
    let totalExpenseMinor = 0;
    for (const row of cashflow) {
      totalIncomeMinor += row.incomeMinor;
      totalExpenseMinor += row.expenseMinor;
    }
    const netMinor = totalIncomeMinor - totalExpenseMinor;
    const savingsRate =
      totalIncomeMinor > 0 ? Math.round((netMinor / totalIncomeMinor) * 100) : 0;
    return { totalIncomeMinor, totalExpenseMinor, netMinor, savingsRate };
  }, [cashflow]);

  const referenceYear = Number(bounds.toDate.slice(0, 4)) || new Date().getFullYear();
  const yoy = useMemo(
    () => aggregateYearOverYear(allTransactions, referenceYear, 'Asia/Kolkata'),
    [allTransactions, referenceYear],
  );

  const yoyDeltaPercent = useMemo(() => {
    let curr = 0;
    let prev = 0;
    for (const row of yoy) {
      curr += row.currentYearMinor;
      prev += row.previousYearMinor;
    }
    if (prev <= 0) return null;
    return Math.round(((curr - prev) / prev) * 100);
  }, [yoy]);

  const velocity = useMemo(
    () => aggregateDailyVelocity(allTransactions, bounds, 'Asia/Kolkata'),
    [allTransactions, bounds],
  );

  const donutData = useMemo(() => {
    const usedColors = new Set<string>();
    return breakdown.items.map((item, idx) => {
      const cat = categoryMap.get(item.categoryId);
      const gradPair = PIE_GRADIENTS[idx % PIE_GRADIENTS.length] ?? ['#6366F1', '#818CF8'];
      // Prefer category color only if it hasn't already been used by an earlier slice;
      // otherwise assign a distinct vibrant color so the pie chart never collapses to one shade.
      const rawCatColor = cat?.color?.toUpperCase();
      const color =
        cat && rawCatColor && !usedColors.has(rawCatColor) ? cat.color : gradPair[0];
      usedColors.add(color.toUpperCase());
      return {
        ...item,
        name: cat?.name ?? 'Category',
        color,
        gradEnd: rawCatColor === color.toUpperCase() ? color : gradPair[1],
      };
    });
  }, [breakdown.items, categoryMap]);

  const filteredCategoryTxs = useMemo(() => {
    if (!selectedCategoryId) return [];
    return filterTransactions(allTransactions, {
      type: 'expense',
      categoryIds: [selectedCategoryId],
      fromDate: bounds.fromDate,
      toDate: bounds.toDate,
    });
  }, [allTransactions, selectedCategoryId, bounds.fromDate, bounds.toDate]);

  const categoryOverview = useMemo(() => {
    if (!selectedCategoryId) return null;
    const cat = categoryMap.get(selectedCategoryId);
    const breakdownItem = donutData.find((d) => d.categoryId === selectedCategoryId);
    const totalMinor = filteredCategoryTxs.reduce((sum, tx) => sum + tx.amountMinor, 0);
    const count = filteredCategoryTxs.length;
    const avgTxMinor = count > 0 ? Math.round(totalMinor / count) : 0;

    let maxTx: (typeof filteredCategoryTxs)[number] | null = null;
    const modeMap = new Map<string, { mode: string; amountMinor: number; count: number }>();

    for (const tx of filteredCategoryTxs) {
      if (!maxTx || tx.amountMinor > maxTx.amountMinor) {
        maxTx = tx;
      }
      const existing = modeMap.get(tx.paymentMode) ?? {
        mode: tx.paymentMode,
        amountMinor: 0,
        count: 0,
      };
      existing.amountMinor += tx.amountMinor;
      existing.count += 1;
      modeMap.set(tx.paymentMode, existing);
    }

    const paymentModes = Array.from(modeMap.values()).sort(
      (a, b) => b.amountMinor - a.amountMinor,
    );

    const dailyVelocity = aggregateDailyVelocity(
      filteredCategoryTxs,
      bounds,
      'Asia/Kolkata',
    );

    return {
      category: cat,
      color: breakdownItem?.color ?? cat?.color ?? '#6366F1',
      name: cat?.name ?? 'Category',
      percentage: breakdownItem?.percentage ?? 0,
      totalMinor,
      count,
      avgTxMinor,
      maxTx,
      paymentModes,
      dailyVelocity,
    };
  }, [selectedCategoryId, categoryMap, donutData, filteredCategoryTxs, bounds]);

  const hasYoyData = useMemo(
    () => yoy.some((row) => row.currentYearMinor > 0 || row.previousYearMinor > 0),
    [yoy],
  );

  const formatAmt = (minor: number) =>
    privacyBlur ? `${symbol} ••••••` : formatMinorUnits(minor, currency);

  const maxPeakMinor = velocity.topPeakDays[0]?.expenseMinor ?? 0;

  return (
    <section aria-labelledby="analytics-heading" className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 id="analytics-heading" className="text-title text-foreground">
            Analytics
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            <span className="font-mono">{bounds.fromDate} → {bounds.toDate}</span>
            <span className="hidden sm:inline"> · Asia/Kolkata</span>
          </p>
        </div>

        {/* Period selector with sliding pill indicator (scrollable on narrow mobile) */}
        <div
          role="tablist"
          aria-label="Analytics period"
          className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-control border border-subtle bg-card p-1"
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
                className={`relative shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${
                  active ? 'text-foreground' : 'text-muted hover:text-foreground'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="analytics-period-pill"
                    transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                    className="absolute inset-0 rounded-lg bg-surface"
                  />
                )}
                <span className="relative z-10">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {preset === 'custom' && (
        <div className="fm-card flex flex-wrap items-center gap-3 p-4">
          <label className="flex items-center gap-2 text-xs text-muted">
            From
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="fm-input w-auto py-1.5 text-xs"
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-muted">
            To
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="fm-input w-auto py-1.5 text-xs"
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
          {/* Clean KPI Strip with hairline dividers */}
          <div className="fm-card grid grid-cols-2 gap-y-5 p-5 lg:grid-cols-4 lg:gap-y-0 lg:divide-x lg:divide-subtle">
            <div className="min-w-0 pr-3 lg:pr-5">
              <p className="inline-flex items-center gap-1.5 text-caption text-muted">
                <ArrowUpRight className="h-3.5 w-3.5 text-expense" aria-hidden="true" />
                Total spent
              </p>
              <p className="mt-1.5 truncate font-mono text-lg font-semibold tabular-nums text-foreground">
                {formatAmt(periodTotals.totalExpenseMinor)}
              </p>
              <p className="mt-0.5 text-[11px] text-muted">
                {donutData.length} active {donutData.length === 1 ? 'category' : 'categories'}
              </p>
            </div>

            <div className="min-w-0 pl-3 lg:px-5">
              <p className="inline-flex items-center gap-1.5 text-caption text-muted">
                <ArrowDownRight className="h-3.5 w-3.5 text-income" aria-hidden="true" />
                Total income
              </p>
              <p className="mt-1.5 truncate font-mono text-lg font-semibold tabular-nums text-foreground">
                {formatAmt(periodTotals.totalIncomeMinor)}
              </p>
              <p className="mt-0.5 text-[11px] text-muted">
                {cashflow.length} {cashflow.length === 1 ? 'month' : 'months'} tracked
              </p>
            </div>

            <div className="min-w-0 pr-3 lg:px-5">
              <p className="inline-flex items-center gap-1.5 text-caption text-muted">
                <PiggyBank className="h-3.5 w-3.5 text-indigo-500" aria-hidden="true" />
                Net cash flow
              </p>
              <p
                className={`mt-1.5 truncate font-mono text-lg font-semibold tabular-nums ${
                  periodTotals.netMinor >= 0 ? 'text-income' : 'text-expense'
                }`}
              >
                {periodTotals.netMinor > 0 && !privacyBlur ? '+' : ''}
                {formatAmt(periodTotals.netMinor)}
              </p>
              <p className="mt-0.5 text-[11px] text-muted">
                {periodTotals.totalIncomeMinor > 0 ? (
                  <>
                    Savings rate:{' '}
                    <span className="font-mono font-medium text-foreground">
                      {privacyBlur ? '••%' : `${periodTotals.savingsRate}%`}
                    </span>
                  </>
                ) : (
                  'No income in period'
                )}
              </p>
            </div>

            <div className="min-w-0 pl-3 lg:pl-5">
              <p className="inline-flex items-center gap-1.5 text-caption text-muted">
                <Wallet className="h-3.5 w-3.5 text-info" aria-hidden="true" />
                Daily average
              </p>
              <p className="mt-1.5 truncate font-mono text-lg font-semibold tabular-nums text-foreground">
                {formatAmt(velocity.averageDailyMinor)}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-muted">
                {donutData[0]
                  ? `Top: ${donutData[0].name} (${privacyBlur ? '••%' : `${donutData[0].percentage}%`})`
                  : 'No spend yet'}
              </p>
            </div>
          </div>

          {/* Row 1: Category Breakdown (Donut + Ranked Bars) & Income vs Expense + Net */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* Category Breakdown */}
            <div className="fm-card p-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-heading text-foreground">Category breakdown</h2>
                  <p className="text-xs text-muted">Select a category for details</p>
                </div>
                {selectedCategoryId && (
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryId(null)}
                    className="fm-btn-ghost h-7 px-2 text-xs"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    Clear
                  </button>
                )}
              </div>

              {donutData.length === 0 ? (
                <div className="flex h-64 items-center justify-center text-center text-xs text-muted">
                  No expenses recorded for this period.
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-1 items-center gap-5 sm:grid-cols-5">
                  <div className="relative h-60 sm:col-span-2 sm:h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart style={{ shapeRendering: 'geometricPrecision' }}>
                        <defs>
                          {donutData.map((item, idx) => (
                            <linearGradient
                              key={`pie-grad-${item.categoryId}`}
                              id={`pieSliceGrad-${idx}`}
                              x1="0"
                              y1="0"
                              x2="1"
                              y2="1"
                            >
                              <stop offset="0%" stopColor={item.color} stopOpacity={1} />
                              <stop offset="100%" stopColor={item.gradEnd} stopOpacity={1} />
                            </linearGradient>
                          ))}
                        </defs>
                        <Pie
                          data={donutData}
                          dataKey="amountMinor"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius="60%"
                          outerRadius="88%"
                          paddingAngle={2.5}
                          cornerRadius={5}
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
                          {donutData.map((item, idx) => (
                            <Cell
                              key={item.categoryId}
                              fill={`url(#pieSliceGrad-${idx})`}
                              opacity={
                                selectedCategoryId === null || selectedCategoryId === item.categoryId
                                  ? 1
                                  : 0.3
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

                  {/* Ranked colorful share bars */}
                  <ul className="max-h-60 space-y-2 overflow-y-auto pr-1 sm:col-span-3">
                    {donutData.map((item) => {
                      const active = selectedCategoryId === item.categoryId;
                      const cat = categoryMap.get(item.categoryId);
                      return (
                        <li key={item.categoryId}>
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedCategoryId((prev) =>
                                prev === item.categoryId ? null : item.categoryId,
                              )
                            }
                            className={`w-full rounded-xl border p-2 text-left transition-colors ${
                              active
                                ? 'border-indigo-500/50 bg-surface'
                                : 'border-transparent bg-surface/35 hover:bg-surface/70'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="flex min-w-0 items-center gap-2">
                                <span
                                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-white"
                                  style={{ backgroundColor: item.color }}
                                >
                                  <CategoryIcon name={cat?.icon ?? 'Tag'} className="h-3 w-3" />
                                </span>
                                <span className="truncate font-medium text-foreground">
                                  {item.name}
                                </span>
                              </span>
                              <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted">
                                <span className="font-semibold text-foreground">
                                  {privacyBlur
                                    ? `${symbol} ••••`
                                    : formatCompactAxis(item.amountMinor, symbol)}
                                </span>{' '}
                                · {item.percentage}%
                              </span>
                            </div>
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-card">
                              <div
                                className="h-full rounded-full transition-all duration-300"
                                style={{
                                  width: `${Math.max(4, item.percentage)}%`,
                                  backgroundColor: item.color,
                                }}
                              />
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>

            {/* Income vs Expense + Net Cashflow Composed Chart */}
            <div className="fm-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-heading text-foreground">
                    Income, expense &amp; net flow
                  </h2>
                  <p className="text-xs text-muted">Monthly comparison with net trendline</p>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-muted">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-emerald-400" />
                    Income
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-rose-400" />
                    Expense
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-cyan-400" />
                    Net
                  </span>
                </div>
              </div>

              {cashflowWithNet.length === 0 ? (
                <div className="flex h-64 items-center justify-center text-xs text-muted">
                  No data for this period.
                </div>
              ) : (
                <div className="mt-4 h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={cashflowWithNet}
                      margin={{ top: 10, right: 8, left: -12, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="incomeBarGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#34D399" stopOpacity={0.95} />
                          <stop offset="100%" stopColor="#059669" stopOpacity={0.75} />
                        </linearGradient>
                        <linearGradient id="expenseBarGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#FB7185" stopOpacity={0.95} />
                          <stop offset="100%" stopColor="#E11D48" stopOpacity={0.75} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="rgba(148,163,184,0.15)"
                        vertical={false}
                      />
                      <XAxis
                        dataKey="monthKey"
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
                        cursor={{ fill: 'rgba(148, 163, 184, 0.08)', radius: 6 }}
                      />
                      <ReferenceLine y={0} stroke="rgba(148,163,184,0.3)" />
                      <Bar
                        dataKey="incomeMinor"
                        name="Income"
                        fill="url(#incomeBarGrad)"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={26}
                      />
                      <Bar
                        dataKey="expenseMinor"
                        name="Expense"
                        fill="url(#expenseBarGrad)"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={26}
                      />
                      <Line
                        type="monotone"
                        dataKey="netMinor"
                        name="Net"
                        stroke="#22D3EE"
                        strokeWidth={2.5}
                        dot={{ r: 3.5, fill: '#22D3EE', stroke: '#09090B', strokeWidth: 1.5 }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Detailed Category Overview (shown when a category is selected) */}
          {categoryOverview && (
            <motion.div
              key={selectedCategoryId}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 360, damping: 30 }}
              aria-label={`${categoryOverview.name} detailed overview`}
              className="fm-card p-5 space-y-5"
              style={{
                borderColor: `${categoryOverview.color}40`,
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-subtle pb-4">
                <div className="flex items-center gap-3">
                  <span
                    className="flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-sm"
                    style={{ backgroundColor: categoryOverview.color }}
                  >
                    <CategoryIcon
                      name={categoryOverview.category?.icon ?? 'Tag'}
                      className="h-5 w-5"
                    />
                  </span>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-semibold text-foreground">
                        {categoryOverview.name} Overview
                      </h2>
                      <span
                        className="rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold"
                        style={{
                          backgroundColor: `${categoryOverview.color}20`,
                          color: categoryOverview.color,
                        }}
                      >
                        {categoryOverview.percentage}% of spend
                      </span>
                    </div>
                    <p className="text-xs text-muted">
                      {bounds.fromDate} → {bounds.toDate}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedCategoryId(null)}
                  className="fm-btn-secondary h-8 px-2.5 text-xs"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Close
                </button>
              </div>

              {/* 4 KPI strip with hairline dividers */}
              <div className="grid grid-cols-2 gap-y-4 border-b border-subtle pb-4 lg:grid-cols-4 lg:gap-y-0 lg:divide-x lg:divide-subtle">
                <div className="min-w-0 pr-3 lg:pr-4">
                  <p className="text-[11px] font-medium text-muted">Total spent</p>
                  <p className="mt-1 truncate font-mono text-base font-semibold tabular-nums text-expense">
                    {formatAmt(categoryOverview.totalMinor)}
                  </p>
                </div>

                <div className="min-w-0 pl-3 lg:px-4">
                  <p className="text-[11px] font-medium text-muted">Transactions</p>
                  <p className="mt-1 font-mono text-base font-semibold tabular-nums text-foreground">
                    {categoryOverview.count}
                  </p>
                  <p className="mt-0.5 truncate font-mono text-[11px] tabular-nums text-muted">
                    Avg {formatAmt(categoryOverview.avgTxMinor)} / tx
                  </p>
                </div>

                <div className="min-w-0 pr-3 lg:px-4">
                  <p className="text-[11px] font-medium text-muted">Highest expense</p>
                  <p className="mt-1 truncate font-mono text-base font-semibold tabular-nums text-foreground">
                    {categoryOverview.maxTx
                      ? formatAmt(categoryOverview.maxTx.amountMinor)
                      : formatAmt(0)}
                  </p>
                  {categoryOverview.maxTx && (
                    <p className="mt-0.5 truncate text-[11px] text-muted">
                      {categoryOverview.maxTx.description ||
                        categoryOverview.maxTx.occurredAt.slice(0, 10)}
                    </p>
                  )}
                </div>

                <div className="min-w-0 pl-3 lg:pl-4">
                  <p className="text-[11px] font-medium text-muted">Daily average</p>
                  <p className="mt-1 truncate font-mono text-base font-semibold tabular-nums text-foreground">
                    {formatAmt(categoryOverview.dailyVelocity.averageDailyMinor)}
                  </p>
                  {categoryOverview.paymentModes[0] && (
                    <p className="mt-0.5 truncate text-[11px] text-muted">
                      Top: {categoryOverview.paymentModes[0].mode} (
                      {categoryOverview.paymentModes[0].count})
                    </p>
                  )}
                </div>
              </div>

              {/* Trend chart + Payment mode breakdown */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <div className="rounded-xl border border-subtle bg-surface/30 p-4 lg:col-span-2">
                  <h3 className="text-xs font-semibold text-foreground">
                    {categoryOverview.name} Daily Trend
                  </h3>
                  {categoryOverview.dailyVelocity.points.length === 0 ? (
                    <p className="mt-6 text-center text-xs text-muted">
                      No trend data for this period.
                    </p>
                  ) : (
                    <div className="mt-3 h-44">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart
                          data={categoryOverview.dailyVelocity.points}
                          margin={{ top: 6, right: 8, left: -12, bottom: 0 }}
                        >
                          <defs>
                            <linearGradient id="catTrendGradient" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor={categoryOverview.color} stopOpacity={0.5} />
                              <stop offset="95%" stopColor={categoryOverview.color} stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke="rgba(148,163,184,0.15)"
                            vertical={false}
                          />
                          <XAxis
                            dataKey="dateKey"
                            tickFormatter={(d: string) => d.slice(5)}
                            tick={{ fontSize: 10, fill: '#94A3B8' }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            tickFormatter={(v: number) =>
                              privacyBlur ? '••' : formatCompactAxis(v, symbol)
                            }
                            tick={{ fontSize: 10, fill: '#94A3B8' }}
                            axisLine={false}
                            tickLine={false}
                          />
                          <Tooltip content={<ChartTooltip currency={currency} />} />
                          <Area
                            type="monotone"
                            dataKey="expenseMinor"
                            name={categoryOverview.name}
                            stroke={categoryOverview.color}
                            strokeWidth={2.5}
                            fill="url(#catTrendGradient)"
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-subtle bg-surface/30 p-4 space-y-3">
                  <h3 className="text-xs font-semibold text-foreground">Payment Modes</h3>
                  {categoryOverview.paymentModes.length === 0 ? (
                    <p className="text-xs text-muted">No payment mode data.</p>
                  ) : (
                    <ul className="space-y-2.5">
                      {categoryOverview.paymentModes.map((pm, idx) => {
                        const pct =
                          categoryOverview.totalMinor > 0
                            ? Math.round((pm.amountMinor / categoryOverview.totalMinor) * 100)
                            : 0;
                        const barColor =
                          VIBRANT_PALETTE[(idx + 2) % VIBRANT_PALETTE.length] ??
                          categoryOverview.color;
                        return (
                          <li key={pm.mode} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-foreground">
                                {pm.mode} <span className="text-muted">({pm.count})</span>
                              </span>
                              <span className="font-mono tabular-nums text-muted">
                                {formatAmt(pm.amountMinor)} · {pct}%
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${pct}%`,
                                  backgroundColor: barColor,
                                }}
                              />
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>

              {/* Transactions list */}
              <div>
                <h3 className="mb-2 text-xs font-semibold text-foreground">
                  Transactions ({filteredCategoryTxs.length})
                </h3>
                <ul className="max-h-56 divide-y divide-subtle/60 overflow-y-auto rounded-xl border border-subtle bg-surface/20">
                  {filteredCategoryTxs.slice(0, 25).map((tx) => (
                    <li
                      key={tx.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-foreground">
                          {tx.description || categoryOverview.name}
                        </p>
                        <p className="text-[11px] text-muted">
                          {tx.occurredAt.slice(0, 10)} · {tx.paymentMode}
                        </p>
                      </div>
                      <MoneyText
                        amountMinor={tx.amountMinor}
                        currency={currency}
                        type="expense"
                        showSign
                        className="shrink-0 text-xs font-semibold"
                      />
                    </li>
                  ))}
                </ul>
              </div>
            </motion.div>
          )}

          {/* Row 2: Daily Spending Velocity + Top 3 Peak Days */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="fm-card p-5 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-info" aria-hidden="true" />
                  <h2 className="text-heading text-foreground">Daily spending velocity</h2>
                </div>
                <span className="fm-badge-warning font-mono tabular-nums">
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
                        <linearGradient id="velocityFillGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#6366F1" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="#6366F1" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="rgba(148,163,184,0.15)"
                        vertical={false}
                      />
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
                        fill="url(#velocityFillGrad)"
                        dot={(dotProps: {
                          cx?: number;
                          cy?: number;
                          payload?: { isPeak?: boolean };
                          index?: number;
                        }) => {
                          if (
                            !dotProps.payload?.isPeak ||
                            dotProps.cx === undefined ||
                            dotProps.cy === undefined
                          ) {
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

            <div className="fm-card p-5">
              <div className="flex items-center gap-2">
                <Flame className="h-4 w-4 text-expense" aria-hidden="true" />
                <h2 className="text-heading text-foreground">Top peak days</h2>
              </div>

              {velocity.topPeakDays.length === 0 ? (
                <p className="mt-6 text-center text-xs text-muted">No peak days yet.</p>
              ) : (
                <ul className="mt-4 divide-y divide-subtle">
                  {velocity.topPeakDays.map((day, idx) => {
                    const pct =
                      maxPeakMinor > 0 ? Math.round((day.expenseMinor / maxPeakMinor) * 100) : 0;
                    const barColors = ['#F59E0B', '#F43F5E', '#6366F1'];
                    return (
                      <li key={day.dateKey} className="space-y-2 py-3 first:pt-1 last:pb-0">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-surface font-mono text-[10px] font-semibold text-muted">
                              {idx + 1}
                            </span>
                            <span className="font-mono text-xs text-foreground">{day.dateKey}</span>
                          </div>
                          <span className="font-mono text-xs font-semibold tabular-nums text-expense">
                            {formatAmt(day.expenseMinor)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: barColors[idx] ?? '#6366F1',
                            }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Row 3: Year-over-Year Comparison */}
          <div className="fm-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-indigo-500" aria-hidden="true" />
                <h2 className="text-heading text-foreground">
                  Year-over-year spending ({referenceYear} vs {referenceYear - 1})
                </h2>
              </div>
              {yoyDeltaPercent !== null && (
                <span
                  className={`fm-badge font-mono tabular-nums ${
                    yoyDeltaPercent <= 0
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {privacyBlur
                    ? '••%'
                    : `${yoyDeltaPercent > 0 ? `+${yoyDeltaPercent}%` : `${yoyDeltaPercent}%`} vs ${referenceYear - 1}`}
                </span>
              )}
            </div>
            {!hasYoyData ? (
              <div className="flex h-48 items-center justify-center text-xs text-muted">
                Not enough historical data for a year-over-year comparison yet.
              </div>
            ) : (
            <div className="mt-4 h-60">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={yoy} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="yoyCurrentFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#8B5CF6" stopOpacity={0.38} />
                      <stop offset="95%" stopColor="#06B6D4" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="rgba(148,163,184,0.15)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="monthLabel"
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
                  <Area
                    type="monotone"
                    dataKey="currentYearMinor"
                    name={String(referenceYear)}
                    stroke="#8B5CF6"
                    strokeWidth={2.5}
                    fill="url(#yoyCurrentFill)"
                    dot={{ r: 3, fill: '#22D3EE', stroke: '#09090B', strokeWidth: 1 }}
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
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

export default AnalyticsPage;
