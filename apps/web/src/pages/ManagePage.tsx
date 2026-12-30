import { motion } from 'framer-motion';
import { CalendarClock, FolderKanban, PieChart, type LucideIcon } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { BudgetsPage } from './BudgetsPage';
import { CategoriesPage } from './CategoriesPage';
import { RecurringPage } from './RecurringPage';

type ManageSection = 'budgets' | 'categories' | 'recurring';

const SECTIONS: Array<{
  id: ManageSection;
  label: string;
  Icon: LucideIcon;
}> = [
  { id: 'budgets', label: 'Budgets', Icon: PieChart },
  { id: 'categories', label: 'Categories', Icon: FolderKanban },
  { id: 'recurring', label: 'Recurring', Icon: CalendarClock },
];

function isValidSection(value: string | null): value is ManageSection {
  return value === 'budgets' || value === 'categories' || value === 'recurring';
}

export function ManagePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const activeSection: ManageSection = isValidSection(rawTab) ? rawTab : 'budgets';

  const setActiveSection = (section: ManageSection) => {
    setSearchParams({ tab: section }, { replace: true });
  };

  return (
    <section aria-labelledby="manage-heading" className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 id="manage-heading" className="text-title text-foreground">
            Manage
          </h1>
          <p className="mt-0.5 text-xs text-muted">
            Budgets, categories, and recurring schedules.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Manage sections"
          className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-control border border-subtle bg-card p-1"
        >
          {SECTIONS.map((section) => {
            const Icon = section.Icon;
            const isActive = activeSection === section.id;
            return (
              <button
                key={section.id}
                role="tab"
                type="button"
                aria-selected={isActive}
                onClick={() => setActiveSection(section.id)}
                className={`relative flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${
                  isActive ? 'text-foreground' : 'text-muted hover:text-foreground'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="manage-section-tab"
                    transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                    className="absolute inset-0 rounded-lg bg-surface"
                  />
                )}
                <Icon className="relative z-10 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="relative z-10">{section.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div role="tabpanel" aria-label={SECTIONS.find((s) => s.id === activeSection)?.label}>
        {activeSection === 'budgets' && <BudgetsPage />}
        {activeSection === 'categories' && <CategoriesPage />}
        {activeSection === 'recurring' && <RecurringPage />}
      </div>
    </section>
  );
}
