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
  description: string;
  Icon: LucideIcon;
}> = [
  {
    id: 'budgets',
    label: 'Budgets',
    description: 'Monthly limits & alerts',
    Icon: PieChart,
  },
  {
    id: 'categories',
    label: 'Categories',
    description: 'Custom icons & colors',
    Icon: FolderKanban,
  },
  {
    id: 'recurring',
    label: 'Recurring',
    description: 'Automated schedules',
    Icon: CalendarClock,
  },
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
    <section aria-labelledby="manage-heading" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 id="manage-heading" className="text-2xl font-semibold tracking-tight">
            Manage
          </h1>
          <p className="mt-1 text-sm text-muted">
            Organize your monthly budgets, transaction categories, and recurring rules in one place.
          </p>
        </div>

        {/* 3-section segmented switcher with Framer Motion layoutId */}
        <div
          role="tablist"
          aria-label="Manage sections"
          className="inline-flex rounded-2xl border border-subtle bg-card/80 p-1 backdrop-blur-md"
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
                className={`relative flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 sm:text-sm ${
                  isActive ? 'text-foreground' : 'text-muted hover:text-foreground'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="manage-section-tab"
                    transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                    className="absolute inset-0 rounded-xl border border-subtle bg-surface shadow-sm"
                  />
                )}
                <Icon className="relative z-10 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="relative z-10">{section.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active section content */}
      <div role="tabpanel" aria-label={SECTIONS.find((s) => s.id === activeSection)?.label}>
        {activeSection === 'budgets' && <BudgetsPage />}
        {activeSection === 'categories' && <CategoriesPage />}
        {activeSection === 'recurring' && <RecurringPage />}
      </div>
    </section>
  );
}
