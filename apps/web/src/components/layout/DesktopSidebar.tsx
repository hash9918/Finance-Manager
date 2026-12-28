import { CURRENCY_CONFIG } from '@finmanager/shared';
import { motion } from 'framer-motion';
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderKanban,
  LogOut,
  Plus,
  Search,
  Wallet,
} from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../../contexts/useAuth';
import { StatusPill } from '../ui/StatusPill';
import { ThemeToggle } from '../ui/ThemeToggle';
import { UserAvatar } from '../ui/UserAvatar';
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
      className={`hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:shrink-0 border-r border-subtle bg-card/70 backdrop-blur-xl transition-[width] duration-200 ${
        collapsed ? 'lg:w-20' : 'lg:w-64'
      }`}
    >
      {/* Brand header */}
      <div className="flex h-16 items-center justify-between border-b border-subtle px-4">
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-glow-brand">
            <Wallet className="h-5 w-5" aria-hidden="true" />
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold tracking-tight text-foreground">
                FinManager
              </p>
              <p className="truncate font-mono text-[11px] text-muted">
                {currencyCode} {currencySymbol} • Offline-first
              </p>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          {collapsed ? (
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Primary actions & shortcut hints */}
      <div className="space-y-2 p-3">
        <button
          type="button"
          onClick={onNewTransaction}
          aria-label="New transaction (shortcut N)"
          className={`flex w-full items-center justify-between rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-3 py-2.5 text-sm font-medium text-white shadow-glow-brand transition-opacity hover:opacity-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${
            collapsed ? 'justify-center px-0' : ''
          }`}
        >
          <span className="flex items-center gap-2">
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!collapsed && <span>New Transaction</span>}
          </span>
          {!collapsed && (
            <kbd className="rounded bg-white/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold">
              N
            </kbd>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Search (shortcut Cmd+K)"
          className={`flex w-full items-center justify-between rounded-xl border border-subtle bg-surface/70 px-3 py-2 text-sm text-muted transition-colors hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
            collapsed ? 'justify-center px-0' : ''
          }`}
        >
          <span className="flex items-center gap-2">
            <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!collapsed && <span>Search</span>}
          </span>
          {!collapsed && (
            <kbd className="rounded border border-subtle bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted">
              ⌘K
            </kbd>
          )}
        </button>
      </div>

      {/* Navigation tabs with layoutId sliding indicator */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
        {NAV_TABS.map((tab) => {
          const Icon = tab.Icon;
          return (
            <NavLink
              key={tab.id}
              to={tab.to}
              end={tab.to === '/'}
              title={collapsed ? tab.label : undefined}
              className={({ isActive }) =>
                `relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                  collapsed ? 'justify-center' : ''
                } ${isActive ? 'text-foreground' : 'text-muted hover:text-foreground'}`
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.span
                      layoutId="desktop-active-tab"
                      transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                      className="absolute inset-0 rounded-xl border border-subtle bg-surface shadow-sm"
                    />
                  )}
                  <Icon className="relative z-10 h-4 w-4 shrink-0" aria-hidden="true" />
                  {!collapsed && <span className="relative z-10">{tab.label}</span>}
                </>
              )}
            </NavLink>
          );
        })}

        <NavLink
          to="/categories"
          title={collapsed ? 'Categories' : undefined}
          className={({ isActive }) =>
            `relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
              collapsed ? 'justify-center' : ''
            } ${isActive ? 'text-foreground' : 'text-muted hover:text-foreground'}`
          }
        >
          {({ isActive }) => (
            <>
              {isActive && (
                <motion.span
                  layoutId="desktop-active-tab"
                  transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                  className="absolute inset-0 rounded-xl border border-subtle bg-surface shadow-sm"
                />
              )}
              <FolderKanban className="relative z-10 h-4 w-4 shrink-0" aria-hidden="true" />
              {!collapsed && <span className="relative z-10">Categories</span>}
            </>
          )}
        </NavLink>

        <NavLink
          to="/portability"
          title={collapsed ? 'Export & Backup' : undefined}
          className={({ isActive }) =>
            `relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
              collapsed ? 'justify-center' : ''
            } ${isActive ? 'text-foreground' : 'text-muted hover:text-foreground'}`
          }
        >
          {({ isActive }) => (
            <>
              {isActive && (
                <motion.span
                  layoutId="desktop-active-tab"
                  transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                  className="absolute inset-0 rounded-xl border border-subtle bg-surface shadow-sm"
                />
              )}
              <Download className="relative z-10 h-4 w-4 shrink-0" aria-hidden="true" />
              {!collapsed && <span className="relative z-10">Export &amp; Backup</span>}
            </>
          )}
        </NavLink>

        <NavLink
          to="/recurring"
          title={collapsed ? 'Recurring Rules' : undefined}
          className={({ isActive }) =>
            `relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
              collapsed ? 'justify-center' : ''
            } ${isActive ? 'text-foreground' : 'text-muted hover:text-foreground'}`
          }
        >
          {({ isActive }) => (
            <>
              {isActive && (
                <motion.span
                  layoutId="desktop-active-tab"
                  transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                  className="absolute inset-0 rounded-xl border border-subtle bg-surface shadow-sm"
                />
              )}
              <CalendarClock className="relative z-10 h-4 w-4 shrink-0" aria-hidden="true" />
              {!collapsed && <span className="relative z-10">Recurring</span>}
            </>
          )}
        </NavLink>
      </nav>

      {/* Footer user, status, theme toggle, logout */}
      <div className="space-y-3 border-t border-subtle p-3">
        {user && (
          <div
            className={`flex items-center ${
              collapsed ? 'justify-center' : 'justify-between gap-2'
            }`}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <UserAvatar user={user} />
              {!collapsed && (
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-foreground">{user.name}</p>
                  <p className="truncate text-[11px] text-muted">{user.email}</p>
                </div>
              )}
            </div>
            {!collapsed && (
              <button
                type="button"
                onClick={() => void logout()}
                aria-label="Sign out"
                title="Sign out"
                className="rounded-lg p-1.5 text-muted hover:bg-surface hover:text-rose-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        <div
          className={`flex items-center ${
            collapsed ? 'flex-col gap-2' : 'justify-between gap-2'
          }`}
        >
          <StatusPill compact={collapsed} />
          <ThemeToggle />
        </div>
      </div>
    </aside>
  );
}
