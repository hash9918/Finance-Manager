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

/**
 * Repository interfaces abstracting data access so Phase 4 can swap the
 * online API implementation for a Dexie.js + outbox implementation cleanly.
 */
export interface CategoryRepository {
  list(): Promise<Category[]>;
  getById(id: string): Promise<Category>;
  create(input: CreateCategoryInput): Promise<Category>;
  update(id: string, input: UpdateCategoryInput): Promise<Category>;
  remove(id: string): Promise<void>;
}

export interface TransactionRepository {
  list(query?: Partial<TransactionListQuery>): Promise<PaginatedTransactions>;
  getById(id: string): Promise<Transaction>;
  create(input: CreateTransactionInput): Promise<Transaction>;
  update(id: string, input: UpdateTransactionInput): Promise<Transaction>;
  remove(id: string): Promise<void>;
}
