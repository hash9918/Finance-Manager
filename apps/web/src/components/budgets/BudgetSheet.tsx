import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CURRENCY_CONFIG,
  parseMajorToMinor,
  type Budget,
  type Category,
} from '@finmanager/shared';
import { Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../contexts/useAuth';
import {
  useCreateBudget,
  useDeleteBudget,
  useUpdateBudget,
} from '../../hooks/useBudgets';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { CategoryIcon } from '../ui/CategoryIcon';

interface BudgetSheetProps {
  open: boolean;
  onClose: () => void;
  month: string;
  categories: Category[];
  editingBudget: Budget | null;
  defaultCategoryId?: string | null;
}

export function BudgetSheet({
  open,
  onClose,
  month,
  categories,
  editingBudget,
  defaultCategoryId = null,
}: BudgetSheetProps) {
  const { user } = useAuth();
  const currency = user?.defaultCurrency ?? 'INR';
  const symbol = CURRENCY_CONFIG[currency].symbol;

  const createBudget = useCreateBudget();
  const updateBudget = useUpdateBudget();
  const deleteBudget = useDeleteBudget();

  const [categoryId, setCategoryId] = useState<string | null>(defaultCategoryId);
  const [limitRaw, setLimitRaw] = useState('');
  const [isRecurringMonthly, setIsRecurringMonthly] = useState(true);
  const dialogRef = useRef<HTMLDivElement>(null);

  useFocusTrap(open, dialogRef);

  const expenseCategories = categories.filter((c) => c.type === 'expense' || c.type === 'both');

  useEffect(() => {
    if (!open) return;
    if (editingBudget) {
      setCategoryId(editingBudget.categoryId);
      setLimitRaw(String(editingBudget.limitMinor / 100));
      setIsRecurringMonthly(editingBudget.isRecurringMonthly);
    } else {
      setCategoryId(defaultCategoryId);
      setLimitRaw('');
      setIsRecurringMonthly(true);
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, editingBudget, defaultCategoryId, onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const limitMinor = parseMajorToMinor(limitRaw, currency);
    if (limitMinor === null || limitMinor <= 0) {
      toast.error('Please enter a valid budget limit greater than zero');
      return;
    }

    try {
      if (editingBudget) {
        await updateBudget.mutateAsync({
          id: editingBudget.id,
          input: {
            categoryId,
            limitMinor,
            isRecurringMonthly,
            month: isRecurringMonthly ? null : month,
            currency,
          },
        });
        toast.success('Budget updated');
      } else {
        await createBudget.mutateAsync({
          categoryId,
          limitMinor,
          isRecurringMonthly,
          month: isRecurringMonthly ? null : month,
          currency,
        });
        toast.success('Budget saved');
      }
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save budget');
    }
  };

  const handleDelete = async () => {
    if (!editingBudget) return;
    try {
      await deleteBudget.mutateAsync(editingBudget.id);
      toast.success('Budget deleted');
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete budget');
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fm-sheet-viewport z-50 flex items-end justify-center sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="budget-sheet-title"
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
            initial={{ opacity: 0, y: 36, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 36, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="relative z-10 flex max-h-[calc(var(--vv-height,100dvh)-1rem)] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-subtle bg-card shadow-2xl sm:rounded-2xl"
          >
            <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden="true">
              <div className="h-1 w-9 rounded-full bg-muted/30" />
            </div>

            <div className="flex items-center justify-between px-6 pb-3 pt-3 sm:pt-5">
              <h2 id="budget-sheet-title" className="text-base font-semibold text-foreground">
                {editingBudget ? 'Edit Budget' : 'Set Monthly Budget'}
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close budget dialog"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-surface hover:text-foreground"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={handleSubmit}
              className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-6 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] pt-2"
            >
              <div>
                <label htmlFor="budget-scope" className="block text-xs font-medium text-muted">
                  Applies To
                </label>
                <select
                  id="budget-scope"
                  value={categoryId ?? '__overall__'}
                  onChange={(e) =>
                    setCategoryId(e.target.value === '__overall__' ? null : e.target.value)
                  }
                  className="mt-1.5 w-full rounded-xl border border-subtle bg-surface/60 px-3 py-2.5 text-sm text-foreground focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                >
                  <option value="__overall__">Overall Monthly Budget</option>
                  {expenseCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
                {categoryId && (
                  <div className="mt-2 flex items-center gap-2 text-xs text-muted">
                    {(() => {
                      const cat = categories.find((c) => c.id === categoryId);
                      if (!cat) return null;
                      return (
                        <>
                          <span
                            className="flex h-5 w-5 items-center justify-center rounded-md text-white"
                            style={{ backgroundColor: cat.color }}
                          >
                            <CategoryIcon name={cat.icon} className="h-3 w-3" />
                          </span>
                          <span>Tracking expenses in {cat.name}</span>
                        </>
                      );
                    })()}
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="budget-limit" className="block text-xs font-medium text-muted">
                  Monthly Limit ({symbol})
                </label>
                <div className="relative mt-1.5">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm text-muted">
                    {symbol}
                  </span>
                  <input
                    id="budget-limit"
                    type="text"
                    inputMode="decimal"
                    autoFocus
                    placeholder="20000"
                    value={limitRaw}
                    onChange={(e) => {
                      const cleaned = e.target.value.replace(/[^0-9.]/g, '');
                      if (/^\d*(?:\.\d{0,2})?$/.test(cleaned)) setLimitRaw(cleaned);
                    }}
                    className="w-full rounded-xl border border-subtle bg-surface/60 py-2.5 pl-8 pr-3 font-mono text-lg font-semibold tabular-nums text-foreground focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-subtle bg-surface/40 px-3.5 py-2.5">
                <div>
                  <p className="text-xs font-medium text-foreground">Recurring every month</p>
                  <p className="text-[11px] text-muted">
                    {isRecurringMonthly
                      ? 'Applies automatically to every month'
                      : `Only applies to ${month}`}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={isRecurringMonthly}
                  onChange={(e) => setIsRecurringMonthly(e.target.checked)}
                  className="h-4 w-4 rounded border-subtle accent-indigo-500"
                />
              </label>

              <div className="flex items-center justify-between gap-2 pt-2">
                {editingBudget ? (
                  <button
                    type="button"
                    onClick={() => void handleDelete()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/20 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-400 hover:bg-rose-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Delete
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-xl border border-subtle px-4 py-2.5 text-xs font-medium text-muted hover:text-foreground"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={createBudget.isPending || updateBudget.isPending}
                    className="rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-5 py-2.5 text-xs font-semibold text-white shadow-glow-brand disabled:opacity-60"
                  >
                    {editingBudget ? 'Update' : 'Save Budget'}
                  </button>
                </div>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
