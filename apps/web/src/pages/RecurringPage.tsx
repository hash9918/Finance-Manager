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
    <div aria-labelledby="recurring-heading" className="space-y-5">
      <div>
        <h2 id="recurring-heading" className="text-heading text-foreground">
          Recurring rules
        </h2>
        <p className="mt-0.5 text-xs text-muted">
          Automated bills, subscriptions, SIPs, and salary schedules.
        </p>
      </div>

      {editing && (
        <form onSubmit={handleSaveEdit} className="fm-card space-y-4 p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">Edit recurring rule</h3>
            <button
              type="button"
              onClick={() => setEditing(null)}
              aria-label="Close edit form"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-muted hover:bg-surface hover:text-foreground"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rec-desc" className="block text-xs font-medium text-muted">
                Description
              </label>
              <input
                id="rec-desc"
                type="text"
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                placeholder="Description"
                className="fm-input mt-1.5"
              />
            </div>
            <div>
              <label htmlFor="rec-amt" className="block text-xs font-medium text-muted">
                Amount
              </label>
              <input
                id="rec-amt"
                type="text"
                inputMode="decimal"
                value={editAmountRaw}
                onChange={(e) => setEditAmountRaw(e.target.value)}
                placeholder="Amount"
                className="fm-input mt-1.5 font-mono"
              />
            </div>
            <div>
              <label htmlFor="rec-freq" className="block text-xs font-medium text-muted">
                Frequency
              </label>
              <select
                id="rec-freq"
                value={editFrequency}
                onChange={(e) => setEditFrequency(e.target.value as RecurringFrequency)}
                className="fm-input mt-1.5"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>
            <div>
              <label htmlFor="rec-interval" className="block text-xs font-medium text-muted">
                Interval
              </label>
              <input
                id="rec-interval"
                type="number"
                inputMode="numeric"
                min={1}
                max={365}
                value={editInterval}
                onChange={(e) => setEditInterval(Math.max(1, Number(e.target.value) || 1))}
                className="fm-input mt-1.5 font-mono"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="fm-btn-secondary h-8 px-3 text-xs"
            >
              Cancel
            </button>
            <button type="submit" className="fm-btn-primary h-8 px-3.5 text-xs">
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
        <div className="rounded-2xl border border-dashed border-subtle bg-card/50 p-10 text-center">
          <span className="fm-icon-container mx-auto h-10 w-10">
            <CalendarClock className="h-4 w-4 text-indigo-500" aria-hidden="true" />
          </span>
          <p className="mt-3 text-sm font-medium text-foreground">No recurring rules yet</p>
          <p className="mt-1 text-xs text-muted">
            Open Quick Add
            <span className="hidden lg:inline">
              {' '}
              (<kbd className="fm-kbd mx-0.5">N</kbd>)
            </span>{' '}
            and switch to the <strong>Recurring</strong> tab to automate bills or salary.
          </p>
        </div>
      ) : (
        <div className="fm-card divide-y divide-subtle overflow-hidden">
          {rules.map((rule) => {
            const cat = categoryMap.get(rule.categoryId);
            return (
              <div
                key={rule.id}
                className={`flex flex-wrap items-center justify-between gap-3 p-4 ${
                  rule.isPaused ? 'opacity-65' : ''
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white"
                    style={{ backgroundColor: cat?.color ?? '#6366F1' }}
                  >
                    <CategoryIcon name={cat?.icon ?? 'Tag'} className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-medium text-foreground">
                        {rule.description || cat?.name || 'Recurring Rule'}
                      </p>
                      <span className="fm-badge bg-surface text-[10px] capitalize text-muted">
                        Every {rule.interval > 1 ? `${rule.interval} ` : ''}
                        {rule.frequency}
                      </span>
                      <span
                        className={
                          rule.isPaused
                            ? 'fm-badge-warning text-[10px]'
                            : 'fm-badge-income text-[10px]'
                        }
                      >
                        {rule.isPaused ? 'Paused' : 'Active'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted">
                      Next: <span className="font-mono">{rule.nextRunAt}</span>
                      {rule.endDate ? ` · Ends ${rule.endDate}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <MoneyText
                    amountMinor={rule.amountMinor}
                    currency={rule.currency}
                    type={rule.type}
                    showSign
                    className="mr-1.5 text-sm font-semibold"
                  />
                  <button
                    type="button"
                    onClick={() => void togglePause(rule)}
                    aria-label={rule.isPaused ? 'Resume rule' : 'Pause rule'}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-surface hover:text-foreground"
                  >
                    {rule.isPaused ? (
                      <Play className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                    ) : (
                      <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(rule)}
                    aria-label={`Edit ${rule.description}`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-surface hover:text-foreground"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(rule)}
                    aria-label={`Delete ${rule.description}`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:bg-surface hover:text-rose-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
