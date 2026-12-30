import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  filterTransactions,
  formatMinorUnits,
  PaymentModeSchema,
  type PaymentMode,
} from '@finmanager/shared';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useAuth } from '../../contexts/useAuth';
import { useCategories } from '../../hooks/useCategories';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { useTransactionsInRange } from '../../hooks/useTransactions';
import { CategoryIcon } from '../ui/CategoryIcon';
import { MoneyText } from '../ui/MoneyText';
import { Skeleton } from '../ui/Skeleton';

type DatePreset = 'all' | 'today' | '7d' | 'month' | '30d' | 'custom';

const PAYMENT_MODES: PaymentMode[] = PaymentModeSchema.options;
const MAX_SLIDER_MAJOR = 100000;

interface SearchFilterDrawerProps {
  open: boolean;
  onClose: () => void;
}

function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

function computePresetDates(preset: DatePreset): { from?: string; to?: string } {
  const now = new Date();
  if (preset === 'all') return {};
  if (preset === 'today') {
    const today = toDateStr(now);
    return { from: today, to: today };
  }
  if (preset === '7d') {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { from: toDateStr(start), to: toDateStr(now) };
  }
  if (preset === '30d') {
    const start = new Date(now);
    start.setDate(start.getDate() - 29);
    return { from: toDateStr(start), to: toDateStr(now) };
  }
  if (preset === 'month') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return { from: toDateStr(start), to: toDateStr(end) };
  }
  return {};
}

export function SearchFilterDrawer({ open, onClose }: SearchFilterDrawerProps) {
  const { user } = useAuth();
  const currency = user?.defaultCurrency ?? 'INR';
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useFocusTrap(open, dialogRef);

  const [rawSearch, setRawSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [showFilters, setShowFilters] = useState(true);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedModes, setSelectedModes] = useState<PaymentMode[]>([]);
  const [minMajor, setMinMajor] = useState(0);
  const [maxMajor, setMaxMajor] = useState(MAX_SLIDER_MAJOR);
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const { data: categories = [] } = useCategories();

  // Debounce search by 250ms
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(rawSearch);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [rawSearch]);

  useEffect(() => {
    if (!open) return;
    setRawSearch('');
    setDebouncedSearch('');
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 40);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const effectiveDates = useMemo(() => {
    if (datePreset === 'custom') {
      return {
        from: customFrom || undefined,
        to: customTo || undefined,
      };
    }
    return computePresetDates(datePreset);
  }, [datePreset, customFrom, customTo]);

  // Use Dexie compound index [userId+occurredAt] for date bounds
  const fromIso = effectiveDates.from ? `${effectiveDates.from}T00:00:00.000Z` : undefined;
  const toIso = effectiveDates.to ? `${effectiveDates.to}T23:59:59.999Z` : undefined;
  const { data: rangeTransactions, isLoading } = useTransactionsInRange(fromIso, toIso);

  const filtered = useMemo(
    () =>
      filterTransactions(rangeTransactions, {
        search: debouncedSearch || undefined,
        categoryIds: selectedCategories.length > 0 ? selectedCategories : undefined,
        paymentModes: selectedModes.length > 0 ? selectedModes : undefined,
        minAmountMinor: minMajor > 0 ? minMajor * 100 : undefined,
        maxAmountMinor: maxMajor < MAX_SLIDER_MAJOR ? maxMajor * 100 : undefined,
        fromDate: effectiveDates.from,
        toDate: effectiveDates.to,
      }),
    [
      rangeTransactions,
      debouncedSearch,
      selectedCategories,
      selectedModes,
      minMajor,
      maxMajor,
      effectiveDates.from,
      effectiveDates.to,
    ],
  );

  const categoryMap = useMemo(() => {
    const map = new Map<string, (typeof categories)[number]>();
    for (const c of categories) map.set(c.id, c);
    return map;
  }, [categories]);

  const toggleCategory = (id: string) => {
    setSelectedCategories((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const toggleMode = (mode: PaymentMode) => {
    setSelectedModes((prev) =>
      prev.includes(mode) ? prev.filter((item) => item !== mode) : [...prev, mode],
    );
  };

  const hasActiveFilters =
    rawSearch.trim().length > 0 ||
    selectedCategories.length > 0 ||
    selectedModes.length > 0 ||
    minMajor > 0 ||
    maxMajor < MAX_SLIDER_MAJOR ||
    datePreset !== 'all';

  const clearAll = () => {
    setRawSearch('');
    setDebouncedSearch('');
    setSelectedCategories([]);
    setSelectedModes([]);
    setMinMajor(0);
    setMaxMajor(MAX_SLIDER_MAJOR);
    setDatePreset('all');
    setCustomFrom('');
    setCustomTo('');
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center px-3 pt-10 sm:px-4 sm:pt-16"
          role="dialog"
          aria-modal="true"
          aria-labelledby="search-drawer-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
          />

          <motion.div
            ref={dialogRef}
            initial={{ opacity: 0, scale: 0.96, y: -10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -10 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="relative z-10 flex max-h-[85dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-subtle bg-card shadow-2xl"
          >
            {/* Search input header */}
            <div className="flex items-center gap-3 border-b border-subtle px-4 py-3.5">
              <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
              <input
                ref={inputRef}
                id="search-drawer-title"
                type="text"
                value={rawSearch}
                onChange={(e) => setRawSearch(e.target.value)}
                placeholder="Search description or tags..."
                className="w-full bg-transparent text-sm text-foreground placeholder:text-muted focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowFilters((prev) => !prev)}
                aria-label="Toggle filters"
                className={`rounded-lg p-1.5 transition-colors ${
                  showFilters
                    ? 'bg-indigo-500/15 text-indigo-400'
                    : 'text-muted hover:bg-surface hover:text-foreground'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close search"
                className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-foreground"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Active filter chips */}
            {hasActiveFilters && (
              <div className="flex items-center gap-2 overflow-x-auto border-b border-subtle bg-surface/40 px-4 py-2">
                {selectedCategories.map((id) => {
                  const cat = categoryMap.get(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => toggleCategory(id)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-medium text-indigo-400"
                    >
                      <span>{cat?.name ?? 'Category'}</span>
                      <X className="h-3 w-3" aria-hidden="true" />
                    </button>
                  );
                })}
                {selectedModes.map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => toggleMode(mode)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-medium text-violet-400"
                  >
                    <span>{mode}</span>
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                ))}
                {(minMajor > 0 || maxMajor < MAX_SLIDER_MAJOR) && (
                  <button
                    type="button"
                    onClick={() => {
                      setMinMajor(0);
                      setMaxMajor(MAX_SLIDER_MAJOR);
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[11px] font-medium text-emerald-400"
                  >
                    <span>
                      {formatMinorUnits(minMajor * 100, currency)}–
                      {formatMinorUnits(maxMajor * 100, currency)}
                    </span>
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
                {datePreset !== 'all' && (
                  <button
                    type="button"
                    onClick={() => {
                      setDatePreset('all');
                      setCustomFrom('');
                      setCustomTo('');
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-400"
                  >
                    <span>
                      {datePreset === 'custom'
                        ? `${customFrom || '…'} → ${customTo || '…'}`
                        : datePreset}
                    </span>
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={clearAll}
                  className="ml-auto shrink-0 text-[11px] font-medium text-rose-400 hover:underline"
                >
                  Clear all
                </button>
              </div>
            )}

            {/* Collapsible Filters */}
            <div className="flex-1 overflow-y-auto">
              {showFilters && (
                <div className="space-y-4 border-b border-subtle p-4">
                  {/* Date presets */}
                  <div>
                    <span className="text-[11px] font-medium uppercase tracking-wider text-muted">
                      Date Range
                    </span>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {(
                        [
                          { id: 'all', label: 'All Time' },
                          { id: 'today', label: 'Today' },
                          { id: '7d', label: 'Last 7d' },
                          { id: 'month', label: 'This Month' },
                          { id: '30d', label: 'Last 30d' },
                          { id: 'custom', label: 'Custom' },
                        ] as const
                      ).map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setDatePreset(p.id)}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            datePreset === p.id
                              ? 'border-indigo-500 bg-indigo-500 text-white'
                              : 'border-subtle bg-surface/50 text-muted hover:text-foreground'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                    {datePreset === 'custom' && (
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <input
                          type="date"
                          aria-label="From date"
                          value={customFrom}
                          onChange={(e) => setCustomFrom(e.target.value)}
                          className="rounded-lg border border-subtle bg-surface/60 px-2.5 py-1.5 text-xs text-foreground"
                        />
                        <input
                          type="date"
                          aria-label="To date"
                          value={customTo}
                          onChange={(e) => setCustomTo(e.target.value)}
                          className="rounded-lg border border-subtle bg-surface/60 px-2.5 py-1.5 text-xs text-foreground"
                        />
                      </div>
                    )}
                  </div>

                  {/* Category multi-select */}
                  <div>
                    <span className="text-[11px] font-medium uppercase tracking-wider text-muted">
                      Categories
                    </span>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {categories.map((cat) => {
                        const selected = selectedCategories.includes(cat.id);
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => toggleCategory(cat.id)}
                            aria-pressed={selected}
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                              selected
                                ? 'border-indigo-500 bg-indigo-500/15 text-foreground'
                                : 'border-subtle bg-surface/50 text-muted hover:text-foreground'
                            }`}
                          >
                            <span
                              className="flex h-4 w-4 items-center justify-center rounded-full text-white"
                              style={{ backgroundColor: cat.color }}
                            >
                              <CategoryIcon name={cat.icon} className="h-2.5 w-2.5" />
                            </span>
                            <span>{cat.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Payment mode multi-select */}
                  <div>
                    <span className="text-[11px] font-medium uppercase tracking-wider text-muted">
                      Payment Modes
                    </span>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {PAYMENT_MODES.map((mode) => {
                        const selected = selectedModes.includes(mode);
                        return (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => toggleMode(mode)}
                            aria-pressed={selected}
                            className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                              selected
                                ? 'border-indigo-500 bg-indigo-500 text-white'
                                : 'border-subtle bg-surface/50 text-muted hover:text-foreground'
                            }`}
                          >
                            {mode}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Amount range sliders */}
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium uppercase tracking-wider text-muted">
                        Amount Range
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-foreground">
                        {formatMinorUnits(minMajor * 100, currency)} –{' '}
                        {maxMajor >= MAX_SLIDER_MAJOR
                          ? 'Any'
                          : formatMinorUnits(maxMajor * 100, currency)}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-3">
                      <input
                        type="range"
                        aria-label="Minimum amount"
                        min={0}
                        max={MAX_SLIDER_MAJOR}
                        step={500}
                        value={minMajor}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setMinMajor(Math.min(v, maxMajor));
                        }}
                        className="accent-indigo-500"
                      />
                      <input
                        type="range"
                        aria-label="Maximum amount"
                        min={0}
                        max={MAX_SLIDER_MAJOR}
                        step={500}
                        value={maxMajor}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setMaxMajor(Math.max(v, minMajor));
                        }}
                        className="accent-violet-500"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Results */}
              <div className="p-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-medium text-muted">
                    {isLoading ? 'Searching...' : `${filtered.length} matching transactions`}
                  </span>
                </div>

                {isLoading ? (
                  <div className="space-y-2.5">
                    {Array.from({ length: 4 }).map((_, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-3 py-1.5">
                        <div className="flex items-center gap-2.5">
                          <Skeleton className="h-8 w-8 rounded-lg" />
                          <div className="space-y-1.5">
                            <Skeleton className="h-3 w-32" />
                            <Skeleton className="h-2.5 w-20" />
                          </div>
                        </div>
                        <Skeleton className="h-3.5 w-16" />
                      </div>
                    ))}
                  </div>
                ) : filtered.length === 0 ? (
                  <div className="py-10 text-center">
                    <p className="text-sm font-medium text-foreground">No matching transactions</p>
                    <p className="mt-1 text-xs text-muted">
                      Try adjusting your search query or clearing active filters.
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y divide-subtle/60">
                    {filtered.slice(0, 50).map((tx) => {
                      const cat = categoryMap.get(tx.categoryId);
                      return (
                        <li
                          key={tx.id}
                          className="flex items-center justify-between gap-3 py-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white"
                              style={{ backgroundColor: cat?.color ?? '#64748B' }}
                            >
                              <CategoryIcon name={cat?.icon ?? 'Tag'} className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-foreground">
                                {tx.description || cat?.name || 'Transaction'}
                              </p>
                              <p className="text-[11px] text-muted">
                                {cat?.name ?? 'Uncategorized'} · {tx.paymentMode} ·{' '}
                                {tx.occurredAt.slice(0, 10)}
                              </p>
                            </div>
                          </div>
                          <MoneyText
                            amountMinor={tx.amountMinor}
                            currency={tx.currency}
                            type={tx.type}
                            showSign
                            className="text-xs font-semibold"
                          />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
