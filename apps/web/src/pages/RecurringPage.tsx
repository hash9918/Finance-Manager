import { useMemo, useState } from 'react';
import {
  advanceOccurrenceDate,
  parseMajorToMinor,
  type RecurringFrequency,
  type RecurringRule,
} from '@finmanager/shared';
import { CalendarClock, Pause, Pencil, Play, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import { MoneyText } from '../components/ui/MoneyText';
import { SkeletonCard } from '../components/ui/Skeleton';
import { useCategories } from '../hooks/useCategories';
import {
  useDeleteRecurringRule,
  useRecurringRules,
  useUpdateRecurringRule,
} from '../hooks/useRecurringRules';

export function RecurringPage() {
  const { data: rules, isLoading } = useRecurringRules();
  const { data: categories = [] } = useCategories();
  const updateRule = useUpdateRecurringRule();
  const deleteRule = useDeleteRecurringRule();

  const [editing, setEditing] = useState<RecurringRule | null>(null);
  const [editAmountRaw, setEditAmountRaw] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editFrequency, setEditFrequency] = useState<RecurringFrequency>('monthly');
  const [editInterval, setEditInterval] = useState(1);

  const categoryMap = useMemo(() => {
    const map = new Map<string, (typeof categories)[number]>();
    for (const c of categories) map.set(c.id, c);
    return map;
  }, [categories]);

  const openEdit = (rule: RecurringRule) => {
    setEditing(rule);
    setEditAmountRaw(String(rule.amountMinor / 100));
    setEditDesc(rule.description);
    setEditFrequency(rule.frequency);
    setEditInterval(rule.interval);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const amountMinor = parseMajorToMinor(editAmountRaw, editing.currency);
    if (amountMinor === null || amountMinor <= 0) {
      toast.error('Enter a valid amount');
      return;
    }

    try {
      const anchor = Number(editing.startDate.slice(8, 10)) || 1;
      const nextRunAt = advanceOccurrenceDate(
        editing.startDate,
        editFrequency,
        editInterval,
        anchor,
      );
      await updateRule.mutateAsync({
        id: editing.id,
        input: {
          amountMinor,
          description: editDesc.trim(),
          frequency: editFrequency,
          interval: editInterval,
          nextRunAt: editing.nextRunAt > editing.startDate ? editing.nextRunAt : nextRunAt,
        },
      });
      toast.success('Recurring rule updated');
      setEditing(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update rule');
    }
  };

  const togglePause = async (rule: RecurringRule) => {
    try {
      await updateRule.mutateAsync({
        id: rule.id,
        input: { isPaused: !rule.isPaused },
      });
      toast.success(rule.isPaused ? 'Rule resumed' : 'Rule paused');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update rule');
    }
  };

  const handleDelete = async (rule: RecurringRule) => {
    try {
      await deleteRule.mutateAsync(rule.id);
      toast.success('Recurring rule deleted');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete rule');
    }
  };

  return (
    <section aria-labelledby="recurring-heading" className="space-y-6">
      <div>
        <h1 id="recurring-heading" className="text-2xl font-semibold tracking-tight">
          Recurring Rules
        </h1>
        <p className="mt-1 text-sm text-muted">
          Automated bills, subscriptions, SIPs, and salary schedules generated idempotently.
        </p>
      </div>

      {editing && (
        <form
          onSubmit={handleSaveEdit}
          className="rounded-2xl border border-subtle bg-card p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">Edit Recurring Rule</h2>
            <button
              type="button"
              onClick={() => setEditing(null)}
              aria-label="Close edit form"
              className="rounded-lg p-1 text-muted hover:text-foreground"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              placeholder="Description"
              className="rounded-xl border border-subtle bg-surface/60 px-3 py-2 text-sm text-foreground"
            />
            <input
              type="text"
              inputMode="decimal"
              value={editAmountRaw}
              onChange={(e) => setEditAmountRaw(e.target.value)}
              placeholder="Amount"
              className="rounded-xl border border-subtle bg-surface/60 px-3 py-2 font-mono text-sm text-foreground"
            />
            <select
              value={editFrequency}
              onChange={(e) => setEditFrequency(e.target.value as RecurringFrequency)}
              className="rounded-xl border border-subtle bg-surface/60 px-3 py-2 text-sm text-foreground"
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
            <input
              type="number"
              min={1}
              max={365}
              value={editInterval}
              onChange={(e) => setEditInterval(Math.max(1, Number(e.target.value) || 1))}
              className="rounded-xl border border-subtle bg-surface/60 px-3 py-2 font-mono text-sm text-foreground"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="rounded-xl border border-subtle px-4 py-2 text-xs text-muted"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 py-2 text-xs font-semibold text-white"
            >
              Save
            </button>
          </div>
        </form>
      )}

      {isLoading ? (
        <div className="space-y-3">
          <SkeletonCard lines={2} />
          <SkeletonCard lines={2} />
        </div>
      ) : rules.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-subtle bg-card/60 p-12 text-center">
          <CalendarClock className="mx-auto h-8 w-8 text-indigo-400" aria-hidden="true" />
          <p className="mt-3 text-sm font-medium text-foreground">No recurring rules yet</p>
          <p className="mt-1 text-xs text-muted">
            Open Quick Add
            <span className="hidden lg:inline">
              {' '}
              (<kbd className="rounded border border-subtle px-1 font-mono">N</kbd>)
            </span>{' '}
            and switch to the <strong>Recurring</strong> tab to automate rent, SIPs, or salary.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {rules.map((rule) => {
            const cat = categoryMap.get(rule.categoryId);
            return (
              <div
                key={rule.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-subtle bg-card p-4 shadow-sm ${
                  rule.isPaused ? 'opacity-60' : ''
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
                    style={{ backgroundColor: cat?.color ?? '#6366F1' }}
                  >
                    <CategoryIcon name={cat?.icon ?? 'Tag'} className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {rule.description || cat?.name || 'Recurring Rule'}
                      </p>
                      <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] font-medium capitalize text-muted">
                        Every {rule.interval > 1 ? `${rule.interval} ` : ''}
                        {rule.frequency}
                      </span>
                      {rule.isPaused && (
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-400">
                          Paused
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted">
                      Next run: <span className="font-mono">{rule.nextRunAt}</span>
                      {rule.endDate ? ` · Ends ${rule.endDate}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <MoneyText
                    amountMinor={rule.amountMinor}
                    currency={rule.currency}
                    type={rule.type}
                    showSign
                    className="mr-2 text-sm font-semibold"
                  />
                  <button
                    type="button"
                    onClick={() => void togglePause(rule)}
                    aria-label={rule.isPaused ? 'Resume rule' : 'Pause rule'}
                    className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-foreground"
                  >
                    {rule.isPaused ? (
                      <Play className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <Pause className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(rule)}
                    aria-label={`Edit ${rule.description}`}
                    className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-foreground"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(rule)}
                    aria-label={`Delete ${rule.description}`}
                    className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-rose-400"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
