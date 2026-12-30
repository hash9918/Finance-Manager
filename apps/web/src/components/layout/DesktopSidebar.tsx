import { CURRENCY_CONFIG } from '@finmanager/shared';
import { motion } from 'framer-motion';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  Wallet,
} from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../../contexts/useAuth';
import { StatusPill } from '../ui/StatusPill';
import { ThemeToggle } from '../ui/ThemeToggle';
import { AccountMenu } from './AccountMenu';
import { NAV_TABS } from './navConfig';

interface DesktopSidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  onOpenSearch: () => void;
  onNewTransaction: () => void;
}

export function DesktopSidebar({
  collapsed,
  onToggleCollapse,
  onOpenSearch,
  onNewTransaction,
}: DesktopSidebarProps) {
  const { user, logout } = useAuth();
  const currencyCode = user?.defaultCurrency ?? 'INR';
  const currencySymbol = CURRENCY_CONFIG[currencyCode].symbol;

  return (
    <aside
      aria-label="Desktop navigation"
      className={`hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:shrink-0 lg:flex-col border-r border-subtle bg-card transition-[width] duration-200 ease-out ${
        collapsed ? 'lg:w-[72px]' : 'lg:w-[248px]'
      }`}
    >
      {/* Brand header */}
      <div
        className={`flex shrink-0 ${
          collapsed
            ? 'flex-col items-center gap-2 px-2 py-3.5'
            : 'h-14 items-center justify-between px-4'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-indigo-600 text-white dark:bg-indigo-500">
            <Wallet className="h-4 w-4" aria-hidden="true" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold tracking-tight text-foreground leading-tight">
                FinManager
              </p>
              <p className="truncate font-mono text-[10px] text-muted leading-tight mt-0.5">
                {currencyCode} {currencySymbol}
              </p>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted transition-colors hover:bg-surface hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
        >
          {collapsed ? (
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Primary actions */}
      <div className="space-y-2 px-3 pb-3 pt-1">
        <button
          type="button"
          onClick={onNewTransaction}
          aria-label="New transaction (shortcut N)"
          title={collapsed ? 'New Transaction (N)' : undefined}
          className={`flex items-center rounded-control bg-indigo-600 text-[13px] font-medium text-white transition-colors hover:bg-indigo-500 active:scale-[0.99] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 dark:bg-indigo-500 dark:hover:bg-indigo-400 ${
            collapsed
              ? 'mx-auto h-9 w-9 justify-center p-0'
              : 'h-9 w-full justify-between px-3'
          }`}
        >
          <span className="flex items-center gap-2">
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!collapsed && <span>New transaction</span>}
          </span>
          {!collapsed && (
            <kbd className="rounded bg-white/15 px-1.5 py-0.5 font-mono text-[10px] font-medium leading-none text-white/90">
              N
            </kbd>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Search (shortcut Cmd+K)"
          title={collapsed ? 'Search (⌘K)' : undefined}
          className={`flex items-center rounded-control bg-surface text-[13px] text-muted transition-colors hover:bg-surface-hover hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${
            collapsed
              ? 'mx-auto h-9 w-9 justify-center p-0'
              : 'h-9 w-full justify-between px-3'
          }`}
        >
          <span className="flex items-center gap-2">
            <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {!collapsed && <span>Search</span>}
          </span>
          {!collapsed && (
            <kbd className="fm-kbd leading-none">⌘K</kbd>
          )}
        </button>
      </div>

      {/* Navigation */}
      <nav aria-label="Primary" className="flex-1 space-y-0.5 overflow-y-auto px-3 py-2">
        {NAV_TABS.map((tab) => {
          const Icon = tab.Icon;
          return (
            <NavLink
              key={tab.id}
              to={tab.to}
              end={tab.to === '/'}
              title={collapsed ? tab.label : undefined}
              className={({ isActive }) =>
                `relative flex h-9 items-center gap-2.5 rounded-control px-2.5 text-[13px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${
                  collapsed ? 'justify-center px-0' : ''
                } ${
                  isActive
                    ? 'text-foreground'
                    : 'text-muted hover:bg-surface/60 hover:text-foreground'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.span
                      layoutId="desktop-active-tab"
                      transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                      className="absolute inset-0 rounded-control bg-surface"
                    />
                  )}
                  <Icon
                    className={`relative z-10 h-4 w-4 shrink-0 ${
                      isActive ? 'text-indigo-600 dark:text-indigo-400' : ''
                    }`}
                    aria-hidden="true"
                  />
                  {!collapsed && (
                    <span className="relative z-10 truncate">{tab.label}</span>
                  )}
                </>
              )}
            </NavLink>
          );
        })}
      </nav>

      {/* Footer status, theme, and account */}
      <div className="space-y-2.5 border-t border-subtle p-3">
        <div
          className={`flex items-center ${
            collapsed ? 'flex-col gap-2' : 'justify-between gap-2 px-0.5'
          }`}
        >
          <StatusPill compact={collapsed} />
          <ThemeToggle />
        </div>

        {user && (
          <div className={collapsed ? 'flex justify-center' : 'min-w-0'}>
            <AccountMenu
              user={user}
              placement="top"
              showDetailsInTrigger={!collapsed}
              triggerAriaLabel="Open desktop account menu"
              onLogout={() => void logout()}
            />
          </div>
        )}
      </div>
    </aside>
  );
}
