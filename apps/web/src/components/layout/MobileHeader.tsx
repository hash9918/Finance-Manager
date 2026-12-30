import { CURRENCY_CONFIG } from '@finmanager/shared';
import { LogOut, Search } from 'lucide-react';
import { useAuth } from '../../contexts/useAuth';
import { StatusPill } from '../ui/StatusPill';
import { ThemeToggle } from '../ui/ThemeToggle';
import { AccountMenu } from './AccountMenu';

interface MobileHeaderProps {
  onOpenSearch: () => void;
}

export function MobileHeader({ onOpenSearch }: MobileHeaderProps) {
  const { user, logout } = useAuth();
  const currencyCode = user?.defaultCurrency ?? 'INR';
  const currencySymbol = CURRENCY_CONFIG[currencyCode].symbol;

  return (
    <header className="sticky top-0 z-30 border-b border-subtle bg-canvas/75 pt-safe backdrop-blur-xl lg:hidden">
      <div className="flex h-14 items-center justify-between px-4">
        <div className="flex items-center gap-2.5">
          {user ? (
            <AccountMenu
              user={user}
              placement="bottom"
              triggerAriaLabel="Open mobile account menu"
              onLogout={() => void logout()}
            />
          ) : (
            <div
              aria-label="User profile placeholder"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-600 text-xs font-semibold text-white ring-2 ring-white/10"
            >
              FM
            </div>
          )}
          <span className="inline-flex items-center rounded-full border border-subtle bg-surface px-2.5 py-0.5 font-mono text-xs font-medium text-foreground">
            {currencyCode} {currencySymbol}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenSearch}
            aria-label="Search transactions"
            title="Search transactions"
            className="inline-flex items-center justify-center rounded-xl border border-subtle bg-surface/80 p-2 text-muted transition-colors hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
          </button>
          <StatusPill />
          <ThemeToggle />
          {user && (
            <button
              type="button"
              onClick={() => void logout()}
              aria-label="Sign out"
              title="Sign out"
              className="inline-flex items-center justify-center rounded-xl border border-subtle bg-surface/80 p-2 text-muted transition-colors hover:text-rose-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
