import {
  createDexieBudgetRepository,
  createDexieCategoryRepository,
  createDexieRecurringRuleRepository,
  createDexieTransactionRepository,
} from './dexieRepositories';
import type {
  BudgetRepository,
  CategoryRepository,
  RecurringRuleRepository,
  TransactionRepository,
} from './types';

export const categoryRepo: CategoryRepository = createDexieCategoryRepository();
export const transactionRepo: TransactionRepository = createDexieTransactionRepository();
export const budgetRepo: BudgetRepository = createDexieBudgetRepository();
export const recurringRepo: RecurringRuleRepository = createDexieRecurringRuleRepository();

export type {
  BudgetRepository,
  CategoryRepository,
  RecurringRuleRepository,
  TransactionRepository,
};
