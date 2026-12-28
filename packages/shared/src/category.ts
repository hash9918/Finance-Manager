import { z } from 'zod';

export const CategoryTypeSchema = z.enum(['expense', 'income', 'both']);
export type CategoryType = z.infer<typeof CategoryTypeSchema>;

export const CategorySchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  icon: z.string(),
  color: z.string(),
  type: CategoryTypeSchema,
  isDefault: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
});
export type Category = z.infer<typeof CategorySchema>;

export const CreateCategorySchema = z.object({
  id: z.string().min(10).max(40).optional(),
  name: z.string().trim().min(1, 'Category name is required').max(40, 'Max 40 characters'),
  icon: z.string().trim().min(1).max(40).default('Tag'),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a 6-digit hex code')
    .default('#6366F1'),
  type: CategoryTypeSchema.default('expense'),
});
export type CreateCategoryInput = z.infer<typeof CreateCategorySchema>;

export const UpdateCategorySchema = z
  .object({
    name: z.string().trim().min(1).max(40).optional(),
    icon: z.string().trim().min(1).max(40).optional(),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, 'Color must be a 6-digit hex code')
      .optional(),
    type: CategoryTypeSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided',
  });
export type UpdateCategoryInput = z.infer<typeof UpdateCategorySchema>;

export interface DefaultCategorySeed {
  name: string;
  icon: string;
  color: string;
  type: CategoryType;
}

export const DEFAULT_CATEGORIES: DefaultCategorySeed[] = [
  { name: 'Food', icon: 'Utensils', color: '#F97316', type: 'expense' },
  { name: 'Groceries', icon: 'ShoppingBasket', color: '#84CC16', type: 'expense' },
  { name: 'Commute', icon: 'Car', color: '#3B82F6', type: 'expense' },
  { name: 'Shopping', icon: 'ShoppingBag', color: '#EC4899', type: 'expense' },
  { name: 'Rent', icon: 'Home', color: '#8B5CF6', type: 'expense' },
  { name: 'Bills', icon: 'Receipt', color: '#F59E0B', type: 'expense' },
  { name: 'Health', icon: 'HeartPulse', color: '#EF4444', type: 'expense' },
  { name: 'Entertainment', icon: 'Film', color: '#06B6D4', type: 'expense' },
  { name: 'Travel', icon: 'Plane', color: '#0EA5E9', type: 'expense' },
  { name: 'Education', icon: 'GraduationCap', color: '#6366F1', type: 'expense' },
  { name: 'Salary', icon: 'Briefcase', color: '#10B981', type: 'income' },
  { name: 'Freelance', icon: 'Laptop', color: '#14B8A6', type: 'income' },
  { name: 'Investments', icon: 'TrendingUp', color: '#22C55E', type: 'both' },
  { name: 'Gifts', icon: 'Gift', color: '#A855F7', type: 'both' },
  { name: 'Other', icon: 'Tag', color: '#64748B', type: 'both' },
];
