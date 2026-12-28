import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { PlusCircle, X } from 'lucide-react';

interface NewTransactionModalProps {
  open: boolean;
  onClose: () => void;
}

export function NewTransactionModal({ open, onClose }: NewTransactionModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-tx-modal-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            className="relative z-10 w-full max-w-md rounded-t-3xl border border-subtle bg-card p-6 pb-8 shadow-2xl sm:rounded-2xl sm:pb-6"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-glow-brand">
                  <PlusCircle className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 id="new-tx-modal-title" className="text-base font-semibold text-foreground">
                    New Transaction
                  </h2>
                  <p className="text-xs text-muted">Offline-first entry placeholder</p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close new transaction dialog"
                className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-5 rounded-xl border border-dashed border-subtle bg-surface/50 p-4 text-center">
              <p className="text-sm font-medium text-foreground">Transaction Composer</p>
              <p className="mt-1 text-xs text-muted">
                Triggered via the <kbd className="rounded border border-subtle px-1 font-mono">N</kbd>{' '}
                shortcut or floating action button. Form &amp; Dexie persistence arrive in Phase 2.
              </p>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 py-2 text-sm font-medium text-white shadow-glow-brand transition-opacity hover:opacity-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
              >
                Done
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
