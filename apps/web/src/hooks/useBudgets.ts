import { useMutation } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { ulid } from 'ulid';
import type { CreateBudgetInput, UpdateBudgetInput } from '@finmanager/shared';
import { useAuth } from '../contexts/useAuth';
import { db } from '../db/database';
import { budgetRepo } from '../repositories';

export function useBudgets() {
  const { user } = useAuth();
  const userId = user?.id;

  const data = useLiveQuery(
    async () => {
      if (!userId) return [];
      const rows = await db.budgets.where('userId').equals(userId).toArray();
      return rows.filter((b) => b.deletedAt === null);
    },
    [userId],
  );

  return {
    data: data ?? [],
    isLoading: data === undefined,
  };
}

export function useCreateBudget() {
  return useMutation({
    networkMode: 'always',
    mutationFn: (input: CreateBudgetInput) =>
      budgetRepo.create({
        ...input,
        id: input.id ?? ulid(),
      }),
  });
}

export function useUpdateBudget() {
  return useMutation({
    networkMode: 'always',
    mutationFn: ({ id, input }: { id: string; input: UpdateBudgetInput }) =>
      budgetRepo.update(id, input),
  });
}

export function useDeleteBudget() {
  return useMutation({
    networkMode: 'always',
    mutationFn: (id: string) => budgetRepo.remove(id),
  });
}
