import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CURRENCY_CONFIG,
  parseMajorToMinor,
  PaymentModeSchema,
  previewNextOccurrenceDates,
  RECURRING_TEMPLATES,
  type PaymentMode,
  type RecurringFrequency,
  type RecurringTemplate,
  type Transaction,
  type TransactionType,
} from '@finmanager/shared';
import { Camera, Delete, Plus, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../contexts/useAuth';
import { useCategories } from '../../hooks/useCategories';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import {
  processDueRecurringRules,
  useCreateRecurringRule,
} from '../../hooks/useRecurringRules';
import {
  useCreateTransaction,
  useUpdateTransaction,
} from '../../hooks/useTransactions';
import {
  evaluateAmountExpression,
  hasMathOperator,
} from '../../lib/amountExpression';
import { scanReceiptImage } from '../../lib/receiptOcr';
import { CategoryIcon } from '../ui/CategoryIcon';

type DrawerTab = 'expense' | 'income' | 'recurring';

const PAYMENT_MODES: PaymentMode[] = PaymentModeSchema.options;
const KEYPAD_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'backspace'] as const;
const MATH_OPERATORS = ['+', '-', '×', '÷'] as const;

interface QuickAddDrawerProps {
  open: boolean;
  onClose: () => void;
  editingTransaction?: Transaction | null;
}

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

function todayDateOnly(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
}

export function QuickAddDrawer({
  open,
  onClose,
  editingTransaction = null,
}: QuickAddDrawerProps) {
  const { user } = useAuth();
  const currency = user?.defaultCurrency ?? 'INR';
  const currencySymbol = CURRENCY_CONFIG[currency].symbol;

  const { data: categories = [] } = useCategories();
  const createTx = useCreateTransaction();
  const updateTx = useUpdateTransaction();
  const createRule = useCreateRecurringRule();

  const amountInputRef = useRef<HTMLInputElement>(null);
  const receiptInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useFocusTrap(open, dialogRef);

  const [tab, setTab] = useState<DrawerTab>('expense');
  const [recurringType, setRecurringType] = useState<TransactionType>('expense');
  const [amountRaw, setAmountRaw] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('UPI');
  const [occurredAtLocal, setOccurredAtLocal] = useState(() => toLocalDateTimeInput(new Date()));
  const [description, setDescription] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');

  // Recurring-specific state
  const [frequency, setFrequency] = useState<RecurringFrequency>('monthly');
  const [interval, setInterval] = useState(1);
  const [startDate, setStartDate] = useState(todayDateOnly);
  const [endDate, setEndDate] = useState('');

  // OCR state
  const [isScanning, setIsScanning] = useState(false);
  const [ocrHighlighted, setOcrHighlighted] = useState<{
    amount: boolean;
    description: boolean;
  }>({ amount: false, description: false });

  const effectiveType: TransactionType =
    tab === 'recurring' ? recurringType : tab === 'income' ? 'income' : 'expense';

  const filteredCategories = useMemo(() => {
    return categories.filter((c) => c.type === effectiveType || c.type === 'both');
  }, [categories, effectiveType]);

  const nextThreeDates = useMemo(
    () =>
      previewNextOccurrenceDates(
        {
          startDate,
          endDate: endDate || null,
          frequency,
          interval: Math.max(1, interval),
        },
        3,
      ),
    [startDate, endDate, frequency, interval],
  );

  useEffect(() => {
    if (!open) return;
    if (editingTransaction) {
      setTab(editingTransaction.type);
      setAmountRaw((editingTransaction.amountMinor / 100).toFixed(2));
      setCategoryId(editingTransaction.categoryId);
      setPaymentMode(editingTransaction.paymentMode);
      setOccurredAtLocal(toLocalDateTimeInput(new Date(editingTransaction.occurredAt)));
      setDescription(editingTransaction.description);
      setTags(editingTransaction.tags);
      setOcrHighlighted({ amount: false, description: false });
    } else {
      setOccurredAtLocal(toLocalDateTimeInput(new Date()));
    }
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
  }, [open, onClose, editingTransaction]);

  useEffect(() => {
    const stillValid = filteredCategories.some((c) => c.id === categoryId);
    if (!stillValid) {
      setCategoryId(filteredCategories[0]?.id ?? '');
    }
  }, [filteredCategories, categoryId]);

  const applyKeypadKey = (key: (typeof KEYPAD_KEYS)[number]) => {
    setOcrHighlighted((prev) => ({ ...prev, amount: false }));
    setAmountRaw((prev) => {
      if (key === 'backspace') return prev.slice(0, -1);
      if (key === '.') {
        // Only prevent duplicate dot within the CURRENT number segment
        const segments = prev.split(/[+\-*×/÷]/);
        const current = segments[segments.length - 1] ?? '';
        if (current.includes('.')) return prev;
        return current ? `${prev}.` : `${prev}0.`;
      }
      return `${prev}${key}`;
    });
  };

  const applyOperator = (op: (typeof MATH_OPERATORS)[number]) => {
    setOcrHighlighted((prev) => ({ ...prev, amount: false }));
    setAmountRaw((prev) => {
      if (!prev) return prev;
      const last = prev[prev.length - 1] ?? '';
      if (['+', '-', '*', '/', '×', '÷'].includes(last)) {
        return `${prev.slice(0, -1)}${op}`;
      }
      return `${prev}${op}`;
    });
  };

  const evaluateExpressionNow = () => {
    const result = evaluateAmountExpression(amountRaw);
    if (result === null || result < 0) return;
    setAmountRaw(Number.isInteger(result) ? String(result) : result.toFixed(2));
  };

  const handleAmountChange = (value: string) => {
    setOcrHighlighted((prev) => ({ ...prev, amount: false }));
    const cleaned = value.replace(/[^0-9.+\-*/×÷]/g, '');
    setAmountRaw(cleaned);
  };

  const expressionPreview = useMemo(() => {
    if (!hasMathOperator(amountRaw)) return null;
    return evaluateAmountExpression(amountRaw);
  }, [amountRaw]);

  const applyTemplate = (tpl: RecurringTemplate) => {
    setRecurringType(tpl.type);
    setDescription(tpl.description);
    setFrequency(tpl.frequency);
    setInterval(tpl.interval);
    setPaymentMode(tpl.paymentMode);
    const matchCat = categories.find(
      (c) => c.name.toLowerCase() === tpl.categoryHint.toLowerCase(),
    );
    if (matchCat) setCategoryId(matchCat.id);
  };

  const handleScanReceipt = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsScanning(true);
    try {
      const result = await scanReceiptImage(file);
      let prefilled = 0;

      if (result.amountMinor !== null) {
        setAmountRaw((result.amountMinor / 100).toFixed(2));
        prefilled += 1;
      }
      if (result.merchant) {
        setDescription(result.merchant);
        prefilled += 1;
      }

      setOcrHighlighted({
        amount: result.amountMinor !== null,
        description: result.merchant !== null,
      });

      if (prefilled > 0) {
        toast.success('Receipt scanned — please review highlighted fields before saving');
      } else {
        toast.info('Could not detect total or merchant; please enter manually');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Receipt scan failed');
    } finally {
      setIsScanning(false);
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
    setEndDate('');
    setOcrHighlighted({ amount: false, description: false });
    setOccurredAtLocal(toLocalDateTimeInput(new Date()));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const evaluated = hasMathOperator(amountRaw)
      ? evaluateAmountExpression(amountRaw)
      : null;
    const normalizedMajor =
      evaluated !== null ? evaluated.toFixed(2) : amountRaw;
    const amountMinor = parseMajorToMinor(normalizedMajor, currency);
    if (amountMinor === null || amountMinor <= 0) {
      toast.error('Please enter a valid amount greater than zero');
      amountInputRef.current?.focus();
      return;
    }

    if (!categoryId) {
      toast.error('Please select a category');
      return;
    }

    try {
      if (tab === 'recurring') {
        await createRule.mutateAsync({
          type: recurringType,
          amountMinor,
          currency,
          categoryId,
          paymentMode,
          description: description.trim(),
          tags,
          frequency,
          interval: Math.max(1, interval),
          startDate,
          endDate: endDate || null,
          isPaused: false,
        });
        if (user?.id) {
          await processDueRecurringRules(user.id);
        }
        toast.success('Recurring rule created');
      } else {
        const parsedDate = new Date(occurredAtLocal);
        const occurredAtIso = Number.isNaN(parsedDate.getTime())
          ? new Date().toISOString()
          : parsedDate.toISOString();

        if (editingTransaction) {
          await updateTx.mutateAsync({
            id: editingTransaction.id,
            input: {
              type: tab,
              amountMinor,
              currency,
              categoryId,
              paymentMode,
              occurredAt: occurredAtIso,
              description: description.trim(),
              tags,
            },
          });
          toast.success('Transaction updated');
        } else {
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
        }
      }
      resetForm();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save');
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fm-sheet-viewport z-50 flex items-end justify-center sm:items-center sm:p-4"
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
            ref={dialogRef}
            initial={{ opacity: 0, y: 40, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 40, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="relative z-10 flex max-h-[calc(var(--vv-height,100dvh)-1rem)] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-subtle bg-card shadow-2xl sm:max-h-[90dvh] sm:rounded-2xl"
          >
            {/* Scanning laser overlay */}
            {isScanning && (
              <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/75 backdrop-blur-sm">
                <div className="relative h-44 w-64 overflow-hidden rounded-2xl border border-indigo-400/50 bg-zinc-900/80">
                  <motion.div
                    initial={{ y: 0 }}
                    animate={{ y: [0, 168, 0] }}
                    transition={{ repeat: Infinity, duration: 1.6, ease: 'easeInOut' }}
                    className="h-1 w-full bg-gradient-to-r from-transparent via-indigo-400 to-transparent shadow-[0_0_16px_2px_rgba(99,102,241,0.9)]"
                  />
                  <div className="flex h-full items-center justify-center text-xs font-medium text-indigo-200">
                    Scanning receipt with OCR...
                  </div>
                </div>
              </div>
            )}

            {/* Mobile drag handle */}
            <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
              <div className="h-1 w-9 rounded-full bg-muted/30" />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between gap-2 px-5 pb-3 pt-3 sm:pt-4">
              <h2 id="quick-add-title" className="text-heading text-foreground">
                {editingTransaction ? 'Edit Transaction' : 'Quick Add'}
              </h2>
              <div className="flex items-center gap-1.5">
                {tab !== 'recurring' && (
                  <>
                    <input
                      ref={receiptInputRef}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={(e) => void handleScanReceipt(e)}
                      className="hidden"
                      aria-label="Scan receipt image"
                    />
                    <button
                      type="button"
                      onClick={() => receiptInputRef.current?.click()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-control bg-indigo-500/10 px-2.5 text-xs font-medium text-indigo-600 transition-colors hover:bg-indigo-500/15 dark:text-indigo-400"
                    >
                      <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Scan Receipt</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close quick add drawer"
                  className="flex h-8 w-8 items-center justify-center rounded-control text-muted transition-colors hover:bg-surface hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Segmented pill switcher */}
            <div className="px-5">
              <div
                role="tablist"
                aria-label="Transaction type"
                className="grid grid-cols-3 rounded-control border border-subtle bg-surface p-1"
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
                      className={`relative rounded-lg py-1.5 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${
                        active ? 'text-foreground' : 'text-muted hover:text-foreground'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="quick-add-segment"
                          transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                          className={`absolute inset-0 rounded-lg shadow-sm ${
                            item === 'income'
                              ? 'bg-emerald-500/15'
                              : item === 'expense'
                                ? 'bg-rose-500/15'
                                : 'bg-indigo-500/15'
                          }`}
                        />
                      )}
                      <span className="relative z-10">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <form
              onSubmit={handleSubmit}
              className="flex flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-5 pb-6 pt-4 pb-safe"
            >
              {/* Recurring templates + type toggle */}
              {tab === 'recurring' && (
                <div className="space-y-3 rounded-2xl border border-subtle bg-surface/40 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium uppercase tracking-wider text-muted">
                      Templates
                    </span>
                    <div className="flex gap-1">
                      {(['expense', 'income'] as const).map((rt) => (
                        <button
                          key={rt}
                          type="button"
                          onClick={() => setRecurringType(rt)}
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium capitalize ${
                            recurringType === rt
                              ? 'bg-indigo-500 text-white'
                              : 'bg-card text-muted'
                          }`}
                        >
                          {rt}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {RECURRING_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => applyTemplate(tpl)}
                        className="rounded-full border border-subtle bg-card px-3 py-1 text-xs font-medium text-foreground hover:border-indigo-500/50"
                      >
                        {tpl.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Amount input */}
              <div
                className={`relative flex items-center justify-center gap-1 rounded-2xl border bg-surface/50 px-4 py-3.5 transition-colors ${
                  ocrHighlighted.amount
                    ? 'border-indigo-500 ring-2 ring-indigo-500/25'
                    : 'border-subtle'
                }`}
              >
                {ocrHighlighted.amount && (
                  <span className="absolute right-2.5 top-2 inline-flex items-center gap-1 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                    <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                    Scanned
                  </span>
                )}
                <span
                  className={`font-mono text-2xl font-semibold ${
                    effectiveType === 'income' ? 'text-income' : 'text-expense'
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
                  className="fm-amount-display w-full max-w-[16rem] bg-transparent text-center font-mono text-3xl font-semibold tabular-nums text-foreground placeholder:text-muted/40 focus:outline-none sm:text-4xl"
                />
              </div>

              {/* Quick inline math operators for adding items or splitting costs */}
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                {MATH_OPERATORS.map((op) => (
                  <button
                    key={op}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applyOperator(op)}
                    aria-label={
                      op === '+'
                        ? 'Add'
                        : op === '-'
                          ? 'Subtract'
                          : op === '×'
                            ? 'Multiply'
                            : 'Divide'
                    }
                    className="flex h-8 w-9 items-center justify-center rounded-lg border border-subtle bg-surface/70 font-mono text-sm font-semibold text-foreground transition-colors active:scale-95 hover:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    {op}
                  </button>
                ))}
                {hasMathOperator(amountRaw) && (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={evaluateExpressionNow}
                    aria-label="Calculate total"
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 font-mono text-xs font-semibold tabular-nums text-indigo-400 transition-colors active:scale-95 hover:bg-indigo-500/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  >
                    <span>=</span>
                    <span>
                      {expressionPreview !== null
                        ? `${currencySymbol}${expressionPreview.toFixed(2)}`
                        : '…'}
                    </span>
                  </button>
                )}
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

              {/* Recurring Schedule Controls OR Date/Time */}
              {tab === 'recurring' ? (
                <div className="space-y-3 rounded-2xl border border-subtle bg-surface/40 p-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="rec-freq" className="block text-[11px] text-muted">
                        Frequency
                      </label>
                      <select
                        id="rec-freq"
                        value={frequency}
                        onChange={(e) => setFrequency(e.target.value as RecurringFrequency)}
                        className="mt-1 w-full rounded-xl border border-subtle bg-card px-2.5 py-2 text-xs text-foreground"
                      >
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly</option>
                        <option value="monthly">Monthly</option>
                        <option value="yearly">Yearly</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="rec-interval" className="block text-[11px] text-muted">
                        Every (interval)
                      </label>
                      <input
                        id="rec-interval"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={365}
                        value={interval}
                        onChange={(e) => setInterval(Math.max(1, Number(e.target.value) || 1))}
                        className="mt-1 w-full rounded-xl border border-subtle bg-card px-2.5 py-2 font-mono text-xs text-foreground"
                      />
                    </div>
                    <div>
                      <label htmlFor="rec-start" className="block text-[11px] text-muted">
                        Start Date
                      </label>
                      <input
                        id="rec-start"
                        type="date"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-subtle bg-card px-2.5 py-2 text-xs text-foreground"
                      />
                    </div>
                    <div>
                      <label htmlFor="rec-end" className="block text-[11px] text-muted">
                        End Date (optional)
                      </label>
                      <input
                        id="rec-end"
                        type="date"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-subtle bg-card px-2.5 py-2 text-xs text-foreground"
                      />
                    </div>
                  </div>
                  <div className="text-[11px] text-muted">
                    Next 3 dates:{' '}
                    <span className="font-mono text-foreground">
                      {nextThreeDates.length > 0 ? nextThreeDates.join(' · ') : 'None'}
                    </span>
                  </div>
                </div>
              ) : (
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
                      className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-muted"
                    >
                      <span>Description</span>
                      {ocrHighlighted.description && (
                        <span className="text-[10px] normal-case text-indigo-400">Scanned</span>
                      )}
                    </label>
                    <input
                      id="tx-description"
                      type="text"
                      maxLength={200}
                      placeholder="Coffee, groceries, rent..."
                      value={description}
                      onChange={(e) => {
                        setOcrHighlighted((prev) => ({ ...prev, description: false }));
                        setDescription(e.target.value);
                      }}
                      className={`mt-1.5 w-full rounded-xl border bg-surface/60 px-3 py-2 text-xs text-foreground placeholder:text-muted focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25 ${
                        ocrHighlighted.description
                          ? 'border-indigo-500 ring-2 ring-indigo-500/30'
                          : 'border-subtle'
                      }`}
                    />
                  </div>
                </div>
              )}

              {tab === 'recurring' && (
                <div>
                  <label
                    htmlFor="rec-description"
                    className="block text-[11px] font-medium uppercase tracking-wider text-muted"
                  >
                    Description
                  </label>
                  <input
                    id="rec-description"
                    type="text"
                    maxLength={200}
                    placeholder="Monthly Rent, Netflix, SIP..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-subtle bg-surface/60 px-3 py-2 text-xs text-foreground"
                  />
                </div>
              )}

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

              {/* Custom numeric keypad — hidden on mobile so native numeric keyboard is used */}
              {tab !== 'recurring' && (
                <div className="hidden grid-cols-3 gap-1.5 md:grid" aria-label="Numeric keypad">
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
              )}

              <button
                type="submit"
                disabled={createTx.isPending || updateTx.isPending || createRule.isPending}
                className="w-full rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 py-3 text-sm font-semibold text-white shadow-glow-brand transition-opacity hover:opacity-95 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
              >
                {createTx.isPending || updateTx.isPending || createRule.isPending
                  ? 'Saving...'
                  : editingTransaction
                    ? 'Save Changes'
                    : tab === 'recurring'
                      ? 'Save Recurring Rule'
                      : tab === 'income'
                        ? 'Add Income'
                        : 'Add Expense'}
              </button>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
