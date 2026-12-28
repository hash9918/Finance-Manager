import { useMutation } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { ulid } from 'ulid';
import type { CreateCategoryInput, UpdateCategoryInput } from '@finmanager/shared';
import { useAuth } from '../contexts/useAuth';
import { db } from '../db/database';
import { categoryRepo } from '../repositories';

export const CATEGORIES_QUERY_KEY = ['categories'] as const;

export function useCategories() {
  const { user } = useAuth();
  const userId = user?.id;

  const data = useLiveQuery(
    async () => {
      if (!userId) return [];
      const rows = await db.categories.where('userId').equals(userId).toArray();
      return rows
        .filter((c) => c.deletedAt === null)
        .sort((a, b) => {
          if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
          return a.name.localeCompare(b.name);
        });
    },
    [userId],
  );

  return {
    data: data ?? [],
    isLoading: data === undefined,
  };
}

export function useCreateCategory() {
  return useMutation({
    networkMode: 'always',
    mutationFn: (input: CreateCategoryInput) =>
      categoryRepo.create({
        ...input,
        id: input.id ?? ulid(),
      }),
  });
}

export function useUpdateCategory() {
  return useMutation({
    networkMode: 'always',
    mutationFn: ({ id, input }: { id: string; input: UpdateCategoryInput }) =>
      categoryRepo.update(id, input),
  });
}

export function useDeleteCategory() {
  return useMutation({
    networkMode: 'always',
    mutationFn: (id: string) => categoryRepo.remove(id),
  });
}
