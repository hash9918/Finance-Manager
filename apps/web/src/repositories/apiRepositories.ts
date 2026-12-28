import type {
  Category,
  CreateCategoryInput,
  CreateTransactionInput,
  PaginatedTransactions,
  Transaction,
  TransactionListQuery,
  UpdateCategoryInput,
  UpdateTransactionInput,
} from '@finmanager/shared';
import { apiFetch } from '../lib/apiClient';
import type { CategoryRepository, TransactionRepository } from './types';

function toQueryString(params: Partial<TransactionListQuery> = {}): string {
  const search = new URLSearchParams();
  if (params.page !== undefined) search.set('page', String(params.page));
  if (params.limit !== undefined) search.set('limit', String(params.limit));
  if (params.from) search.set('from', params.from);
  if (params.to) search.set('to', params.to);
  if (params.type) search.set('type', params.type);
  if (params.categoryId) search.set('categoryId', params.categoryId);
  if (params.paymentMode) search.set('paymentMode', params.paymentMode);
  if (params.search) search.set('search', params.search);
  const str = search.toString();
  return str ? `?${str}` : '';
}

export const apiCategoryRepository: CategoryRepository = {
  async list(): Promise<Category[]> {
    const res = await apiFetch<{ items: Category[] }>('/api/categories');
    return res.items;
  },
  async getById(id: string): Promise<Category> {
    const res = await apiFetch<{ item: Category }>(`/api/categories/${encodeURIComponent(id)}`);
    return res.item;
  },
  async create(input: CreateCategoryInput): Promise<Category> {
    const res = await apiFetch<{ item: Category }>('/api/categories', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return res.item;
  },
  async update(id: string, input: UpdateCategoryInput): Promise<Category> {
    const res = await apiFetch<{ item: Category }>(`/api/categories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
    return res.item;
  },
  async remove(id: string): Promise<void> {
    await apiFetch<{ ok: true }>(`/api/categories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
};

export const apiTransactionRepository: TransactionRepository = {
  async list(query?: Partial<TransactionListQuery>): Promise<PaginatedTransactions> {
    return apiFetch<PaginatedTransactions>(`/api/transactions${toQueryString(query)}`);
  },
  async getById(id: string): Promise<Transaction> {
    const res = await apiFetch<{ item: Transaction }>(
      `/api/transactions/${encodeURIComponent(id)}`,
    );
    return res.item;
  },
  async create(input: CreateTransactionInput): Promise<Transaction> {
    const res = await apiFetch<{ item: Transaction }>('/api/transactions', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return res.item;
  },
  async update(id: string, input: UpdateTransactionInput): Promise<Transaction> {
    const res = await apiFetch<{ item: Transaction }>(
      `/api/transactions/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      },
    );
    return res.item;
  },
  async remove(id: string): Promise<void> {
    await apiFetch<{ ok: true }>(`/api/transactions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
};
