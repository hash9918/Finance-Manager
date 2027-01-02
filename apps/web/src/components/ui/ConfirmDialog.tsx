import { useEffect, useId, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, X } from 'lucide-react';
import { useFocusTrap } from '../../hooks/useFocusTrap';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  details?: string[];
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning';
  isBusy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Accessible second-step confirmation dialog for destructive or high-impact actions.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  details,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'danger',
  isBusy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  useFocusTrap(open, dialogRef);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        onCancel();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, isBusy, onCancel]);

  const isDanger = tone === 'danger';

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fm-sheet-viewport z-50 flex items-end justify-center sm:items-center sm:p-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={descriptionId}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => {
              if (!isBusy) onCancel();
            }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
          />

          <motion.div
            ref={dialogRef}
            initial={{ opacity: 0, y: 28, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 28, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="relative z-10 flex w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-subtle bg-card p-6 shadow-2xl sm:rounded-2xl"
          >
            <div className="mb-3 flex justify-center sm:hidden" aria-hidden="true">
              <div className="h-1 w-9 rounded-full bg-muted/30" />
            </div>

            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    isDanger
                      ? 'bg-rose-500/15 text-rose-500'
                      : 'bg-amber-500/15 text-amber-500'
                  }`}
                >
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <h2 id={titleId} className="text-base font-semibold text-foreground">
                    {title}
                  </h2>
                  <p id={descriptionId} className="mt-1 text-xs leading-relaxed text-muted">
                    {description}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={isBusy}
                onClick={onCancel}
                aria-label="Close confirmation dialog"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface hover:text-foreground disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {details && details.length > 0 && (
              <ul
                className={`mt-4 space-y-1.5 rounded-xl border p-3 text-xs ${
                  isDanger
                    ? 'border-rose-500/25 bg-rose-500/5 text-foreground'
                    : 'border-amber-500/25 bg-amber-500/5 text-foreground'
                }`}
              >
                {details.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <span
                      className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                        isDanger ? 'bg-rose-500' : 'bg-amber-500'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={isBusy}
                onClick={onCancel}
                className="fm-btn-secondary w-full text-xs sm:w-auto"
              >
                {cancelLabel}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={onConfirm}
                className={`inline-flex w-full items-center justify-center gap-1.5 rounded-[0.625rem] px-4 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-50 sm:w-auto ${
                  isDanger
                    ? 'bg-rose-600 hover:bg-rose-500'
                    : 'bg-amber-600 hover:bg-amber-500'
                }`}
              >
                {isBusy ? 'Processing...' : confirmLabel}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
