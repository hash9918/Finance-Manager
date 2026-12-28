import type {
  Budget,
  Category,
  CreateBudgetInput,
  CreateCategoryInput,
  CreateTransactionInput,
  PaginatedTransactions,
  Transaction,
  TransactionListQuery,
  UpdateBudgetInput,
  UpdateCategoryInput,
  UpdateTransactionInput,
} from '@finmanager/shared';

/**
 * Repository interfaces abstracting data access so local Dexie.js + outbox
 * storage is cleanly decoupled from UI hooks.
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

export interface BudgetRepository {
  list(): Promise<Budget[]>;
  getById(id: string): Promise<Budget>;
  create(input: CreateBudgetInput): Promise<Budget>;
  update(id: string, input: UpdateBudgetInput): Promise<Budget>;
  remove(id: string): Promise<void>;
}
