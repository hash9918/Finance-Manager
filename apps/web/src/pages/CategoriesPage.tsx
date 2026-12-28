import { useState } from 'react';
import type { Category, CategoryType } from '@finmanager/shared';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { CategoryIcon } from '../components/ui/CategoryIcon';
import {
  CATEGORY_COLOR_OPTIONS,
  CATEGORY_ICON_OPTIONS,
} from '../components/ui/categoryOptions';
import { SkeletonCard } from '../components/ui/Skeleton';
import {
  useCategories,
  useCreateCategory,
  useDeleteCategory,
  useUpdateCategory,
} from '../hooks/useCategories';

export function CategoriesPage() {
  const { data: categories = [], isLoading } = useCategories();
  const createCat = useCreateCategory();
  const updateCat = useUpdateCategory();
  const deleteCat = useDeleteCategory();

  const [editing, setEditing] = useState<Category | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  const [name, setName] = useState('');
  const [icon, setIcon] = useState('Tag');
  const [color, setColor] = useState('#6366F1');
  const [type, setType] = useState<CategoryType>('expense');

  const openCreate = () => {
    setEditing(null);
    setName('');
    setIcon('Tag');
    setColor('#6366F1');
    setType('expense');
    setFormOpen(true);
  };

  const openEdit = (cat: Category) => {
    setEditing(cat);
    setName(cat.name);
    setIcon(cat.icon);
    setColor(cat.color);
    setType(cat.type);
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error('Category name is required');
      return;
    }

    try {
      if (editing) {
        await updateCat.mutateAsync({
          id: editing.id,
          input: { name: trimmed, icon, color, type },
        });
        toast.success('Category updated');
      } else {
        await createCat.mutateAsync({ name: trimmed, icon, color, type });
        toast.success('Category created');
      }
      setFormOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save category');
    }
  };

  const handleDelete = async (cat: Category) => {
    try {
      await deleteCat.mutateAsync(cat.id);
      toast.success(`Deleted "${cat.name}"`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete category');
    }
  };

  return (
    <section aria-labelledby="categories-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 id="categories-heading" className="text-2xl font-semibold tracking-tight">
            Categories
          </h1>
          <p className="mt-1 text-sm text-muted">
            Organize expenses and income with custom icons and colors.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 py-2 text-sm font-medium text-white shadow-glow-brand transition-opacity hover:opacity-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Category
        </button>
      </div>

      {formOpen && (
        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-subtle bg-card p-5 shadow-sm dark:shadow-card-dark space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground">
              {editing ? 'Edit Category' : 'Create Category'}
            </h2>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              aria-label="Close category form"
              className="rounded-lg p-1 text-muted hover:bg-surface hover:text-foreground"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="cat-name" className="block text-xs font-medium text-muted">
                Name
              </label>
              <input
                id="cat-name"
                type="text"
                maxLength={40}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Subscriptions"
                className="mt-1.5 w-full rounded-xl border border-subtle bg-surface/60 px-3 py-2 text-sm text-foreground focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
              />
            </div>

            <div>
              <label htmlFor="cat-type" className="block text-xs font-medium text-muted">
                Type
              </label>
              <select
                id="cat-type"
                value={type}
                onChange={(e) => setType(e.target.value as CategoryType)}
                className="mt-1.5 w-full rounded-xl border border-subtle bg-surface/60 px-3 py-2 text-sm text-foreground focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/25"
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
                <option value="both">Both</option>
              </select>
            </div>
          </div>

          {/* Icon Picker */}
          <div>
            <span className="block text-xs font-medium text-muted">Icon</span>
            <div className="mt-2 grid grid-cols-8 gap-2 sm:grid-cols-12">
              {CATEGORY_ICON_OPTIONS.map((iconName) => {
                const selected = icon === iconName;
                return (
                  <button
                    key={iconName}
                    type="button"
                    onClick={() => setIcon(iconName)}
                    aria-label={`Select icon ${iconName}`}
                    aria-pressed={selected}
                    className={`flex h-9 w-9 items-center justify-center rounded-xl border transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                      selected
                        ? 'border-indigo-500 text-white'
                        : 'border-subtle bg-surface/60 text-muted hover:text-foreground'
                    }`}
                    style={selected ? { backgroundColor: color } : undefined}
                  >
                    <CategoryIcon name={iconName} className="h-4 w-4" />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Color Picker */}
          <div>
            <span className="block text-xs font-medium text-muted">Color</span>
            <div className="mt-2 flex flex-wrap gap-2">
              {CATEGORY_COLOR_OPTIONS.map((swatch) => {
                const selected = color.toLowerCase() === swatch.toLowerCase();
                return (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setColor(swatch)}
                    aria-label={`Select color ${swatch}`}
                    aria-pressed={selected}
                    className={`h-7 w-7 rounded-full transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                      selected ? 'scale-110 ring-2 ring-white ring-offset-2 ring-offset-card' : ''
                    }`}
                    style={{ backgroundColor: swatch }}
                  />
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-xl border border-subtle px-4 py-2 text-xs font-medium text-muted hover:text-foreground"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createCat.isPending || updateCat.isPending}
              className="rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 py-2 text-xs font-semibold text-white shadow-glow-brand disabled:opacity-60"
            >
              {editing ? 'Save Changes' : 'Create'}
            </button>
          </div>
        </form>
      )}

      {isLoading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <SkeletonCard lines={1} />
          <SkeletonCard lines={1} />
          <SkeletonCard lines={1} />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {categories.map((cat) => (
            <div
              key={cat.id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-subtle bg-card p-4 shadow-sm dark:shadow-card-dark"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
                  style={{ backgroundColor: cat.color }}
                >
                  <CategoryIcon name={cat.icon} className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{cat.name}</p>
                  <p className="text-[11px] capitalize text-muted">
                    {cat.type} {cat.isDefault ? '• Default' : '• Custom'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => openEdit(cat)}
                  aria-label={`Edit ${cat.name}`}
                  className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(cat)}
                  aria-label={`Delete ${cat.name}`}
                  className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-rose-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
