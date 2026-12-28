import {
  createDexieBudgetRepository,
  createDexieCategoryRepository,
  createDexieTransactionRepository,
} from './dexieRepositories';
import type { BudgetRepository, CategoryRepository, TransactionRepository } from './types';

export const categoryRepo: CategoryRepository = createDexieCategoryRepository();
export const transactionRepo: TransactionRepository = createDexieTransactionRepository();
export const budgetRepo: BudgetRepository = createDexieBudgetRepository();

export type { BudgetRepository, CategoryRepository, TransactionRepository };
