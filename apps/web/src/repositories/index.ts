import {
  createDexieCategoryRepository,
  createDexieTransactionRepository,
} from './dexieRepositories';
import type { CategoryRepository, TransactionRepository } from './types';

export const categoryRepo: CategoryRepository = createDexieCategoryRepository();
export const transactionRepo: TransactionRepository = createDexieTransactionRepository();

export type { CategoryRepository, TransactionRepository };
