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
      className="fixed inset-x-0 bottom-0 z-30 border-t border-subtle bg-card/85 pb-safe backdrop-blur-xl lg:hidden"
    >
      <div className="mx-auto grid h-16 max-w-lg grid-cols-5 items-center px-2">
        {leftTabs.map((tab) => (
          <MobileNavItem key={tab.id} tab={tab} />
        ))}

        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={onNewTransaction}
            aria-label="New transaction"
            className="-mt-6 flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 p-3.5 text-white shadow-glow-brand ring-4 ring-canvas transition-transform active:scale-95 focus:outline-none focus-visible:ring-indigo-400"
          >
            <Plus className="h-6 w-6" aria-hidden="true" />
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
        `relative flex flex-col items-center justify-center gap-1 py-1.5 text-[11px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-xl ${
          isActive ? 'text-foreground' : 'text-muted hover:text-foreground'
        }`
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <motion.span
              layoutId="mobile-active-tab"
              transition={{ type: 'spring', stiffness: 450, damping: 35 }}
              className="absolute inset-x-2 top-0.5 h-0.5 rounded-full bg-gradient-to-r from-indigo-500 to-violet-600"
            />
          )}
          <Icon className="h-5 w-5" aria-hidden="true" />
          <span>{tab.label}</span>
        </>
      )}
    </NavLink>
  );
}
