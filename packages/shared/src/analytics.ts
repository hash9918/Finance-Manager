import type { Transaction } from './transaction.js';

export type AnalyticsPeriodPreset =
  | 'this_month'
  | 'last_3_months'
  | 'financial_year'
  | 'custom';

export interface DateRangeBounds {
  fromDate: string; // YYYY-MM-DD
  toDate: string; // YYYY-MM-DD
}

/**
 * Convert an ISO timestamp to a YYYY-MM-DD date key in the specified IANA timezone.
 * Defaults to Asia/Kolkata so midnight IST boundaries are exact.
 */
export function toLocalDateKey(
  isoString: string,
  timeZone = 'Asia/Kolkata',
): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString.slice(0, 10);
  }

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

function daysInMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function getPeriodDateRange(
  preset: AnalyticsPeriodPreset,
  now: Date = new Date(),
  timeZone = 'Asia/Kolkata',
  custom?: Partial<DateRangeBounds>,
): DateRangeBounds {
  const todayKey = toLocalDateKey(now.toISOString(), timeZone);
  const year = Number(todayKey.slice(0, 4));
  const month = Number(todayKey.slice(5, 7));

  if (preset === 'custom' && custom?.fromDate && custom?.toDate) {
    return { fromDate: custom.fromDate, toDate: custom.toDate };
  }

  if (preset === 'last_3_months') {
    let startYear = year;
    let startMonth = month - 2;
    while (startMonth <= 0) {
      startMonth += 12;
      startYear -= 1;
    }
    return {
      fromDate: `${startYear}-${pad2(startMonth)}-01`,
      toDate: `${year}-${pad2(month)}-${pad2(daysInMonth(year, month))}`,
    };
  }

  if (preset === 'financial_year') {
    // Indian Financial Year: April 1 to March 31
    const fyStartYear = month >= 4 ? year : year - 1;
    return {
      fromDate: `${fyStartYear}-04-01`,
      toDate: `${fyStartYear + 1}-03-31`,
    };
  }

  // Default: this_month
  return {
    fromDate: `${year}-${pad2(month)}-01`,
    toDate: `${year}-${pad2(month)}-${pad2(daysInMonth(year, month))}`,
  };
}

export interface CategoryBreakdownItem {
  categoryId: string;
  amountMinor: number;
  percentage: number;
}

export function aggregateCategoryBreakdown(
  transactions: Array<Pick<Transaction, 'type' | 'amountMinor' | 'categoryId' | 'occurredAt' | 'deletedAt'>>,
  bounds: DateRangeBounds,
  timeZone = 'Asia/Kolkata',
): { totalExpenseMinor: number; items: CategoryBreakdownItem[] } {
  const byCat = new Map<string, number>();
  let totalExpenseMinor = 0;

  for (const tx of transactions) {
    if (tx.deletedAt !== null || tx.type !== 'expense') continue;
    const key = toLocalDateKey(tx.occurredAt, timeZone);
    if (key < bounds.fromDate || key > bounds.toDate) continue;
    totalExpenseMinor += tx.amountMinor;
    byCat.set(tx.categoryId, (byCat.get(tx.categoryId) ?? 0) + tx.amountMinor);
  }

  const items: CategoryBreakdownItem[] = Array.from(byCat.entries())
    .map(([categoryId, amountMinor]) => ({
      categoryId,
      amountMinor,
      percentage:
        totalExpenseMinor > 0
          ? Math.round((amountMinor / totalExpenseMinor) * 1000) / 10
          : 0,
    }))
    .sort((a, b) => b.amountMinor - a.amountMinor);

  return { totalExpenseMinor, items };
}

export interface MonthlyCashflowPoint {
  monthKey: string; // YYYY-MM
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
}

export function aggregateMonthlyCashflow(
  transactions: Array<Pick<Transaction, 'type' | 'amountMinor' | 'occurredAt' | 'deletedAt'>>,
  bounds: DateRangeBounds,
  timeZone = 'Asia/Kolkata',
): MonthlyCashflowPoint[] {
  const map = new Map<string, MonthlyCashflowPoint>();

  // Pre-fill all months in range
  const startY = Number(bounds.fromDate.slice(0, 4));
  const startM = Number(bounds.fromDate.slice(5, 7));
  const endY = Number(bounds.toDate.slice(0, 4));
  const endM = Number(bounds.toDate.slice(5, 7));

  let cy = startY;
  let cm = startM;
  while (cy < endY || (cy === endY && cm <= endM)) {
    const monthKey = `${cy}-${pad2(cm)}`;
    map.set(monthKey, { monthKey, incomeMinor: 0, expenseMinor: 0, netMinor: 0 });
    cm += 1;
    if (cm > 12) {
      cm = 1;
      cy += 1;
    }
    if (map.size > 60) break;
  }

  for (const tx of transactions) {
    if (tx.deletedAt !== null) continue;
    const key = toLocalDateKey(tx.occurredAt, timeZone);
    if (key < bounds.fromDate || key > bounds.toDate) continue;
    const monthKey = key.slice(0, 7);
    const entry = map.get(monthKey) ?? {
      monthKey,
      incomeMinor: 0,
      expenseMinor: 0,
      netMinor: 0,
    };
    if (tx.type === 'income') {
      entry.incomeMinor += tx.amountMinor;
    } else {
      entry.expenseMinor += tx.amountMinor;
    }
    entry.netMinor = entry.incomeMinor - entry.expenseMinor;
    map.set(monthKey, entry);
  }

  return Array.from(map.values()).sort((a, b) => a.monthKey.localeCompare(b.monthKey));
}

export interface YoYPoint {
  monthLabel: string;
  currentYearMinor: number;
  previousYearMinor: number;
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function aggregateYearOverYear(
  transactions: Array<Pick<Transaction, 'type' | 'amountMinor' | 'occurredAt' | 'deletedAt'>>,
  referenceYear: number,
  timeZone = 'Asia/Kolkata',
): YoYPoint[] {
  const currentYear = new Array<number>(12).fill(0);
  const previousYear = new Array<number>(12).fill(0);

  for (const tx of transactions) {
    if (tx.deletedAt !== null || tx.type !== 'expense') continue;
    const key = toLocalDateKey(tx.occurredAt, timeZone);
    const y = Number(key.slice(0, 4));
    const mIdx = Number(key.slice(5, 7)) - 1;
    if (mIdx < 0 || mIdx > 11) continue;
    if (y === referenceYear) {
      currentYear[mIdx] = (currentYear[mIdx] ?? 0) + tx.amountMinor;
    } else if (y === referenceYear - 1) {
      previousYear[mIdx] = (previousYear[mIdx] ?? 0) + tx.amountMinor;
    }
  }

  return MONTH_LABELS.map((label, idx) => ({
    monthLabel: label,
    currentYearMinor: currentYear[idx] ?? 0,
    previousYearMinor: previousYear[idx] ?? 0,
  }));
}

export interface DailyVelocityPoint {
  dateKey: string;
  expenseMinor: number;
  isPeak: boolean;
}

export interface DailyVelocityResult {
  points: DailyVelocityPoint[];
  averageDailyMinor: number;
  peakDay: { dateKey: string; expenseMinor: number } | null;
  topPeakDays: Array<{ dateKey: string; expenseMinor: number }>;
}

export function aggregateDailyVelocity(
  transactions: Array<Pick<Transaction, 'type' | 'amountMinor' | 'occurredAt' | 'deletedAt'>>,
  bounds: DateRangeBounds,
  timeZone = 'Asia/Kolkata',
): DailyVelocityResult {
  const byDay = new Map<string, number>();

  for (const tx of transactions) {
    if (tx.deletedAt !== null || tx.type !== 'expense') continue;
    const key = toLocalDateKey(tx.occurredAt, timeZone);
    if (key < bounds.fromDate || key > bounds.toDate) continue;
    byDay.set(key, (byDay.get(key) ?? 0) + tx.amountMinor);
  }

  if (byDay.size === 0) {
    return {
      points: [],
      averageDailyMinor: 0,
      peakDay: null,
      topPeakDays: [],
    };
  }

  const sortedDays = Array.from(byDay.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  const total = sortedDays.reduce((sum, [, val]) => sum + val, 0);
  const averageDailyMinor = Math.round(total / sortedDays.length);

  const ranked = [...sortedDays]
    .sort((a, b) => b[1] - a[1])
    .map(([dateKey, expenseMinor]) => ({ dateKey, expenseMinor }));
  const peakDay = ranked[0] ?? null;
  const topPeakDays = ranked.slice(0, 3);

  const points: DailyVelocityPoint[] = sortedDays.map(([dateKey, expenseMinor]) => ({
    dateKey,
    expenseMinor,
    isPeak: peakDay !== null && dateKey === peakDay.dateKey,
  }));

  return {
    points,
    averageDailyMinor,
    peakDay,
    topPeakDays,
  };
}
