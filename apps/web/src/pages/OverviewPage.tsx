import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import type { Transaction } from '@finmanager/shared';
import { CalendarClock, Download, FolderKanban, Pencil, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { HeroBento } from '../components/overview/HeroBento';
import { QuickAddDrawer } from '../components/transactions/QuickAddDrawer';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import { MoneyText } from '../components/ui/MoneyText';
import { Skeleton } from '../components/ui/Skeleton';
import { useAuth } from '../contexts/useAuth';
import { useBudgets } from '../hooks/useBudgets';
import { useCategories } from '../hooks/useCategories';
import { useDeleteTransaction, useTransactions } from '../hooks/useTransactions';

function formatRelativeDate(iso: string): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function OverviewPage() {
  const { user } = useAuth();
  const currency = user?.defaultCurrency ?? 'INR';
  const { data: categories = [] } = useCategories();
  const { data: budgets = [] } = useBudgets();
  const { data: txPage, isLoading } = useTransactions({ page: 1, limit: 200 });
  const deleteTx = useDeleteTransaction();
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  const categoryMap = useMemo(() => {
    const map = new Map<string, (typeof categories)[number]>();
    for (const c of categories) map.set(c.id, c);
    return map;
  }, [categories]);

  const allItems = txPage?.items ?? [];
  const recentItems = allItems.slice(0, 20);

  const handleDelete = async (id: string) => {
    try {
      await deleteTx.mutateAsync(id);
      toast.success('Transaction deleted');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete transaction');
    }
  };

  return (
    <section aria-labelledby="overview-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 id="overview-heading" className="text-2xl font-semibold tracking-tight">
            Overview
          </h1>
          <p className="mt-1 text-sm text-muted">
            Press{' '}
            <kbd className="rounded border border-subtle px-1 font-mono text-[11px]">N</kbd> or
            tap <span className="font-semibold">+</span> to add a transaction.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            to="/recurring"
            className="inline-flex items-center gap-1.5 rounded-xl border border-subtle bg-card px-3 py-1.5 text-xs font-medium text-muted transition-colors hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Recurring</span>
          </Link>
          <Link
            to="/portability"
            className="inline-flex items-center gap-1.5 rounded-xl border border-subtle bg-card px-3 py-1.5 text-xs font-medium text-muted transition-colors hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Backup</span>
          </Link>
          <Link
            to="/categories"
            className="inline-flex items-center gap-1.5 rounded-xl border border-subtle bg-card px-3 py-1.5 text-xs font-medium text-muted transition-colors hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <FolderKanban className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Categories</span>
          </Link>
        </div>
      </div>

      {/* Hero Bento Grid */}
      <HeroBento
        currency={currency}
        transactions={allItems}
        categories={categories}
        budgets={budgets}
      />

      {/* Recent Transactions List */}
      <div className="rounded-2xl border border-subtle bg-card shadow-sm dark:shadow-card-dark">
        <div className="flex items-center justify-between border-b border-subtle px-5 py-3.5">
          <h2 className="text-sm font-semibold text-foreground">Recent Transactions</h2>
          {txPage && (
            <span className="font-mono text-xs tabular-nums text-muted">
              {txPage.total} total
            </span>
          )}
        </div>

        {isLoading ? (
          <div className="divide-y divide-white/5 px-5 py-2">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="flex items-center justify-between gap-4 py-3.5">
                <div className="flex items-center gap-3">
                  <Skeleton className="h-10 w-10 rounded-xl" />
                  <div className="space-y-2">
                    <Skeleton className="h-3.5 w-36" />
                    <Skeleton className="h-2.5 w-24" />
                  </div>
                </div>
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
        ) : recentItems.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-foreground">No transactions yet</p>
            <p className="mt-1 text-xs text-muted">
              Tap the <span className="font-semibold">+</span> button or press{' '}
              <kbd className="rounded border border-subtle px-1 font-mono">N</kbd> to record your
              first expense or income.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-subtle/60">
            {recentItems.map((tx, idx) => {
              const cat = categoryMap.get(tx.categoryId);
              return (
                <motion.li
                  key={tx.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.25,
                    delay: Math.min(idx * 0.035, 0.35),
                    ease: 'easeOut',
                  }}
                  className="flex items-center justify-between gap-3 px-5 py-3.5 transition-colors hover:bg-surface/40"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
                      style={{ backgroundColor: cat?.color ?? '#64748B' }}
                    >
                      <CategoryIcon name={cat?.icon ?? 'Tag'} className="h-5 w-5" />
                    </span>

                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {tx.description || cat?.name || 'Transaction'}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                        <span>{cat?.name ?? 'Uncategorized'}</span>
                        <span>•</span>
                        <span>{tx.paymentMode}</span>
                        <span>•</span>
                        <span>{formatRelativeDate(tx.occurredAt)}</span>
                      </div>
                      {tx.tags.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {tx.tags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full bg-surface px-2 py-0.5 text-[10px] text-muted"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <MoneyText
                      amountMinor={tx.amountMinor}
                      currency={tx.currency}
                      type={tx.type}
                      showSign
                      className="text-sm font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() => setEditingTx(tx)}
                      aria-label={`Edit transaction ${tx.description || cat?.name || ''}`}
                      className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(tx.id)}
                      aria-label={`Delete transaction ${tx.description || cat?.name || ''}`}
                      className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-rose-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </motion.li>
              );
            })}
          </ul>
        )}
      </div>

      <QuickAddDrawer
        open={editingTx !== null}
        editingTransaction={editingTx}
        onClose={() => setEditingTx(null)}
      />
    </section>
  );
}
