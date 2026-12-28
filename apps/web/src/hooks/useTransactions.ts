import { useMutation } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { ulid } from 'ulid';
import type {
  CreateTransactionInput,
  TransactionListQuery,
  UpdateTransactionInput,
} from '@finmanager/shared';
import { useAuth } from '../contexts/useAuth';
import { db } from '../db/database';
import { transactionRepo } from '../repositories';
import { filterTransactionsLocally } from '../repositories/dexieRepositories';

export const TRANSACTIONS_QUERY_KEY = ['transactions'] as const;

export function useTransactions(query: Partial<TransactionListQuery> = {}) {
  const { user } = useAuth();
  const userId = user?.id;
  const queryKey = JSON.stringify(query);

  const data = useLiveQuery(
    async () => {
      if (!userId) {
        return { items: [], total: 0, page: 1, limit: query.limit ?? 20, totalPages: 0 };
      }
      const rows = await db.transactions.where('userId').equals(userId).toArray();
      return filterTransactionsLocally(rows, query);
    },
    [userId, queryKey],
  );

  return {
    data,
    isLoading: data === undefined,
  };
}

export function useTransactionsInRange(fromIso?: string, toIso?: string) {
  const { user } = useAuth();
  const userId = user?.id;

  const data = useLiveQuery(
    async () => {
      if (!userId) return [];
      const lower = fromIso ?? '0000-01-01T00:00:00.000Z';
      const upper = toIso ?? '9999-12-31T23:59:59.999Z';
      const rows = await db.transactions
        .where('[userId+occurredAt]')
        .between([userId, lower], [userId, upper], true, true)
        .toArray();
      return rows.filter((tx) => tx.deletedAt === null);
    },
    [userId, fromIso, toIso],
  );

  return {
    data: data ?? [],
    isLoading: data === undefined,
  };
}

export function useCreateTransaction() {
  return useMutation({
    networkMode: 'always',
    mutationFn: (input: CreateTransactionInput) =>
      transactionRepo.create({
        ...input,
        id: input.id ?? ulid(),
      }),
  });
}

export function useUpdateTransaction() {
  return useMutation({
    networkMode: 'always',
    mutationFn: ({ id, input }: { id: string; input: UpdateTransactionInput }) =>
      transactionRepo.update(id, input),
  });
}

export function useDeleteTransaction() {
  return useMutation({
    networkMode: 'always',
    mutationFn: (id: string) => transactionRepo.remove(id),
  });
}
