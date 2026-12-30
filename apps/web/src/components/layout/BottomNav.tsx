import { motion } from 'framer-motion';
import { Plus } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { NAV_TABS } from './navConfig';

interface BottomNavProps {
  onNewTransaction: () => void;
}

export function BottomNav({ onNewTransaction }: BottomNavProps) {
  const leftTabs = NAV_TABS.slice(0, 2);
  const rightTabs = NAV_TABS.slice(2, 4);

  return (
    <nav
      aria-label="Mobile navigation"
      className="fm-mobile-bottom-nav fixed inset-x-0 bottom-0 z-30 border-t border-subtle bg-card/90 pb-safe backdrop-blur-md lg:hidden"
    >
      <div className="fm-nav-gutter mx-auto grid h-16 max-w-lg grid-cols-5 items-center">
        {leftTabs.map((tab) => (
          <MobileNavItem key={tab.id} tab={tab} />
        ))}

        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={onNewTransaction}
            aria-label="New transaction"
            className="-mt-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-fab transition-transform duration-150 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-card dark:bg-indigo-500"
          >
            <Plus className="h-5 w-5 stroke-[2.25]" aria-hidden="true" />
          </button>
        </div>

        {rightTabs.map((tab) => (
          <MobileNavItem key={tab.id} tab={tab} />
        ))}
      </div>
    </nav>
  );
}

function MobileNavItem({ tab }: { tab: (typeof NAV_TABS)[number] }) {
  const Icon = tab.Icon;

  return (
    <NavLink
      to={tab.to}
      end={tab.to === '/'}
      className={({ isActive }) =>
        `relative flex min-h-[48px] flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 text-[11px] font-medium leading-none transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${
          isActive
            ? 'text-indigo-600 dark:text-indigo-400'
            : 'text-muted hover:text-foreground'
        }`
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <motion.span
              layoutId="mobile-active-tab"
              transition={{ type: 'spring', stiffness: 460, damping: 36 }}
              className="absolute inset-x-3 top-0 h-[2px] rounded-full bg-indigo-600 dark:bg-indigo-400"
            />
          )}
          <Icon className="h-[19px] w-[19px]" aria-hidden="true" />
          <span className="truncate max-w-full">{tab.label}</span>
        </>
      )}
    </NavLink>
  );
}
