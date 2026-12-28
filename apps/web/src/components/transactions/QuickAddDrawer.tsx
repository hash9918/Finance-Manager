import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CURRENCY_CONFIG,
  parseMajorToMinor,
  PaymentModeSchema,
  type PaymentMode,
  type TransactionType,
} from '@finmanager/shared';
import { CalendarClock, Delete, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../contexts/useAuth';
import { useCategories } from '../../hooks/useCategories';
import { useCreateTransaction } from '../../hooks/useTransactions';
import { CategoryIcon } from '../ui/CategoryIcon';

type DrawerTab = 'expense' | 'income' | 'recurring';

const PAYMENT_MODES: PaymentMode[] = PaymentModeSchema.options;
const KEYPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'backspace'] as const;

interface QuickAddDrawerProps {
  open: boolean;
  onClose: () => void;
}

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

export function QuickAddDrawer({ open, onClose }: QuickAddDrawerProps) {
  const { user } = useAuth();
  const currency = user?.defaultCurrency ?? 'INR';
  const currencySymbol = CURRENCY_CONFIG[currency].symbol;

  const { data: categories = [] } = useCategories();
  const createTx = useCreateTransaction();

  const amountInputRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<DrawerTab>('expense');
  const [amountRaw, setAmountRaw] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('UPI');
  const [occurredAtLocal, setOccurredAtLocal] = useState(() => toLocalDateTimeInput(new Date()));
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');

  const filteredCategories = useMemo(() => {
    const txType: TransactionType = tab === 'income' ? 'income' : 'expense';
    return categories.filter((c) => c.type === txType || c.type === 'both');
  }, [categories, tab]);

  useEffect(() => {
    if (!open) return;
    setOccurredAtLocal(toLocalDateTimeInput(new Date()));
    const timer = window.setTimeout(() => {
      amountInputRef.current?.focus();
    }, 60);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (tab === 'recurring') return;
    const stillValid = filteredCategories.some((c) => c.id === categoryId);
    if (!stillValid) {
      setCategoryId(filteredCategories[0]?.id ?? '');
    }
  }, [filteredCategories, categoryId, tab]);

  const applyKeypadKey = (key: (typeof KEYPAD_KEYS)[number]) => {
    setAmountRaw((prev) => {
      if (key === 'backspace') return prev.slice(0, -1);
      if (key === '.') {
        if (prev.includes('.')) return prev;
        return prev ? `${prev}.` : '0.';
      }
      const next = prev === '0' ? key : `${prev}${key}`;
      if (!/^\d*(?:\.\d{0,2})?$/.test(next)) return prev;
      return next;
    });
  };

  const handleAmountChange = (value: string) => {
    const cleaned = value.replace(/[^0-9.]/g, '');
    if (/^\d*(?:\.\d{0,2})?$/.test(cleaned)) {
      setAmountRaw(cleaned);
    }
  };

  const addTag = () => {
    const trimmed = tagInput.trim().replace(/,+$/, '');
    if (!trimmed) return;
    if (tags.includes(trimmed) || tags.length >= 10) {
      setTagInput('');
      return;
    }
    setTags((prev) => [...prev, trimmed]);
    setTagInput('');
  };

  const removeTag = (target: string) => {
    setTags((prev) => prev.filter((t) => t !== target));
  };

  const resetForm = () => {
    setAmountRaw('');
    setDescription('');
    setTags([]);
    setTagInput('');
    setOccurredAtLocal(toLocalDateTimeInput(new Date()));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (tab === 'recurring') return;

    const amountMinor = parseMajorToMinor(amountRaw, currency);
    if (amountMinor === null || amountMinor <= 0) {
      toast.error('Please enter a valid amount greater than zero');
      amountInputRef.current?.focus();
      return;
    }

    if (!categoryId) {
      toast.error('Please select a category');
      return;
    }

    const parsedDate = new Date(occurredAtLocal);
    const occurredAtIso = Number.isNaN(parsedDate.getTime())
      ? new Date().toISOString()
      : parsedDate.toISOString();

    try {
      await createTx.mutateAsync({
        type: tab,
        amountMinor,
        currency,
        categoryId,
        paymentMode,
        occurredAt: occurredAtIso,
        description: description.trim(),
        tags,
      });
      toast.success(tab === 'income' ? 'Income added' : 'Expense added');
      resetForm();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save transaction');
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quick-add-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 40, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="relative z-10 flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-subtle bg-card shadow-2xl sm:rounded-2xl"
          >
            {/* Mobile drag handle */}
            <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
              <div className="h-1.5 w-10 rounded-full bg-white/15" />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between px-5 pb-3 pt-3 sm:pt-4">
              <h2 id="quick-add-title" className="text-base font-semibold text-foreground">
                Quick Add
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close quick add drawer"
                className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {/* Segmented pill switcher */}
            <div className="px-5">
              <div
                role="tablist"
                aria-label="Transaction type"
                className="grid grid-cols-3 rounded-xl border border-subtle bg-surface/70 p-1"
              >
                {(['expense', 'income', 'recurring'] as const).map((item) => {
                  const active = tab === item;
                  const label =
                    item === 'expense' ? 'Expense' : item === 'income' ? 'Income' : 'Recurring';
                  return (
                    <button
                      key={item}
                      role="tab"
                      type="button"
                      aria-selected={active}
                      onClick={() => setTab(item)}
                      className={`relative rounded-lg py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                        active ? 'text-foreground' : 'text-muted hover:text-foreground'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="quick-add-segment"
                          transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                          className={`absolute inset-0 rounded-lg border border-subtle shadow-sm ${
                            item === 'income'
                              ? 'bg-emerald-500/15'
                              : item === 'expense'
                                ? 'bg-rose-500/15'
                                : 'bg-card'
                          }`}
                        />
                      )}
                      <span className="relative z-10">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {tab === 'recurring' ? (
              <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-400">
                  <CalendarClock className="h-6 w-6" aria-hidden="true" />
                </span>
                <p className="mt-4 text-sm font-semibold text-foreground">
                  Recurring Rules Coming Soon
                </p>
                <p className="mt-1 max-w-xs text-xs text-muted">
                  Automated idempotent recurring transactions will arrive in a later phase. Use
                  Expense or Income for now.
                </p>
              </div>
            ) : (
              <form
                onSubmit={handleSubmit}
                className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 pb-6 pt-4 pb-safe"
              >
                {/* Oversized amount input */}
                <div className="flex items-center justify-center gap-1 rounded-2xl border border-subtle bg-surface/50 px-4 py-3">
                  <span
                    className={`font-mono text-2xl font-semibold ${
                      tab === 'income' ? 'text-income' : 'text-expense'
                    }`}
                  >
                    {currencySymbol}
                  </span>
                  <input
                    ref={amountInputRef}
                    type="text"
                    inputMode="decimal"
                    aria-label="Amount"
                    placeholder="0.00"
                    value={amountRaw}
                    onChange={(e) => handleAmountChange(e.target.value)}
                    className="w-48 bg-transparent text-center font-mono text-4xl font-bold tabular-nums text-foreground placeholder:text-muted/40 focus:outline-none"
                  />
                </div>

                {/* Horizontally scrollable category chips */}
                <div>
                  <span className="text-[11px] font-medium uppercase tracking-wider text-muted">
                    Category
                  </span>
                  <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
                    {filteredCategories.map((cat) => {
                      const selected = cat.id === categoryId;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setCategoryId(cat.id)}
                          aria-pressed={selected}
                          className={`flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                            selected
                              ? 'border-indigo-500/60 bg-indigo-500/10 text-foreground'
                              : 'border-subtle bg-surface/50 text-muted hover:text-foreground'
                          }`}
                        >
                          <span
                            className="flex h-6 w-6 items-center justify-center rounded-lg text-white"
                            style={{ backgroundColor: cat.color }}
                          >
                            <CategoryIcon name={cat.icon} className="h-3.5 w-3.5" />
                          </span>
                          <span>{cat.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Payment mode pills */}
                <div>
                  <span className="text-[11px] font-medium uppercase tracking-wider text-muted">
                    Payment Mode
                  </span>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {PAYMENT_MODES.map((mode) => {
                      const selected = paymentMode === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setPaymentMode(mode)}
                          aria-pressed={selected}
                          className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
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

                {/* Date/time & description */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="tx-occurred-at"
                      className="block text-[11px] font-medium uppercase tracking-wider text-muted"
                    >
                      Date &amp; Time
                    </label>
                    <input
                      id="tx-occurred-at"
                      type="datetime-local"
                      value={occurredAtLocal}
                      onChange={(e) => setOccurredAtLocal(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-subtle bg-surface/60 px-3 py-2 text-xs text-foreground focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="tx-description"
                      className="block text-[11px] font-medium uppercase tracking-wider text-muted"
                    >
                      Description
                    </label>
                    <input
                      id="tx-description"
                      type="text"
                      maxLength={200}
                      placeholder="Coffee, groceries, rent..."
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-subtle bg-surface/60 px-3 py-2 text-xs text-foreground placeholder:text-muted focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                    />
                  </div>
                </div>

                {/* Tag chips */}
                <div>
                  <label
                    htmlFor="tx-tag-input"
                    className="block text-[11px] font-medium uppercase tracking-wider text-muted"
                  >
                    Tags
                  </label>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 rounded-xl border border-subtle bg-surface/60 px-2.5 py-1.5">
                    {tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-[11px] font-medium text-indigo-400"
                      >
                        #{tag}
                        <button
                          type="button"
                          onClick={() => removeTag(tag)}
                          aria-label={`Remove tag ${tag}`}
                          className="hover:text-foreground"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                    <input
                      id="tx-tag-input"
                      type="text"
                      placeholder="Add tag & press Enter"
                      value={tagInput}
                      onChange={(e) => setTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ',') {
                          e.preventDefault();
                          addTag();
                        }
                      }}
                      className="min-w-[120px] flex-1 bg-transparent py-0.5 text-xs text-foreground placeholder:text-muted focus:outline-none"
                    />
                    {tagInput.trim() && (
                      <button
                        type="button"
                        onClick={addTag}
                        aria-label="Add tag"
                        className="rounded-md p-1 text-indigo-400 hover:bg-indigo-500/10"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Custom numeric keypad */}
                <div className="grid grid-cols-3 gap-1.5" aria-label="Numeric keypad">
                  {KEYPAD_KEYS.map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => applyKeypadKey(key)}
                      aria-label={key === 'backspace' ? 'Delete last digit' : `Digit ${key}`}
                      className="flex h-11 items-center justify-center rounded-xl border border-subtle bg-surface/60 font-mono text-base font-medium text-foreground transition-colors active:scale-95 hover:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      {key === 'backspace' ? (
                        <Delete className="h-4 w-4 text-muted" aria-hidden="true" />
                      ) : (
                        key
                      )}
                    </button>
                  ))}
                </div>

                <button
                  type="submit"
                  disabled={createTx.isPending}
                  className="w-full rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 py-3 text-sm font-semibold text-white shadow-glow-brand transition-opacity hover:opacity-95 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                  {createTx.isPending
                    ? 'Saving...'
                    : tab === 'income'
                      ? 'Add Income'
                      : 'Add Expense'}
                </button>
              </form>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
