import { useMutation } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { ulid } from 'ulid';
import {
  generateDueOccurrences,
  toLocalDateKey,
  type CreateRecurringRuleInput,
  type UpdateRecurringRuleInput,
} from '@finmanager/shared';
import { useAuth } from '../contexts/useAuth';
import { db } from '../db/database';
import { recurringRepo, transactionRepo } from '../repositories';

export function useRecurringRules() {
  const { user } = useAuth();
  const userId = user?.id;

  const data = useLiveQuery(
    async () => {
      if (!userId) return [];
      const rows = await db.recurringRules.where('userId').equals(userId).toArray();
      return rows
        .filter((r) => r.deletedAt === null)
        .sort((a, b) => a.nextRunAt.localeCompare(b.nextRunAt));
    },
    [userId],
  );

  return {
    data: data ?? [],
    isLoading: data === undefined,
  };
}

export function useCreateRecurringRule() {
  return useMutation({
    networkMode: 'always',
    mutationFn: (input: CreateRecurringRuleInput) =>
      recurringRepo.create({
        ...input,
        id: input.id ?? ulid(),
      }),
  });
}

export function useUpdateRecurringRule() {
  return useMutation({
    networkMode: 'always',
    mutationFn: ({ id, input }: { id: string; input: UpdateRecurringRuleInput }) =>
      recurringRepo.update(id, input),
  });
}

export function useDeleteRecurringRule() {
  return useMutation({
    networkMode: 'always',
    mutationFn: (id: string) => recurringRepo.remove(id),
  });
}

/**
 * Idempotently generate any due recurring occurrences up to today (Asia/Kolkata)
 * using occurrenceKey = `${ruleId}::${occurrenceDate}`.
 */
export async function processDueRecurringRules(userId: string): Promise<number> {
  const todayKey = toLocalDateKey(new Date().toISOString(), 'Asia/Kolkata');
  const rules = await db.recurringRules.where('userId').equals(userId).toArray();
  let createdCount = 0;

  for (const rule of rules) {
    if (rule.deletedAt !== null || rule.isPaused) continue;

    const { occurrences, nextRunAt } = generateDueOccurrences(rule, todayKey);
    if (occurrences.length === 0) continue;

    for (const occ of occurrences) {
      const existing = await db.transactions
        .where('occurrenceKey')
        .equals(occ.occurrenceKey)
        .first();
      if (existing) continue;

      const created = await transactionRepo.create(occ.transactionInput);
      await db.transactions.update(created.id, { occurrenceKey: occ.occurrenceKey });
      createdCount += 1;
    }

    if (nextRunAt !== rule.nextRunAt) {
      await recurringRepo.update(rule.id, { nextRunAt });
    }
  }

  return createdCount;
}
