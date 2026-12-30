import { CURRENCY_CONFIG } from '@finmanager/shared';
import { Search } from 'lucide-react';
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
    <header className="sticky top-0 z-30 border-b border-subtle bg-canvas/85 pt-safe backdrop-blur-md lg:hidden">
      <div className="flex h-[52px] items-center justify-between gap-2 px-3 pl-safe pr-safe sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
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
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-[11px] font-semibold text-white dark:bg-indigo-500"
            >
              FM
            </div>
          )}
          <div className="flex min-w-0 items-baseline gap-1.5">
            <span className="truncate text-sm font-semibold tracking-tight text-foreground">
              FinManager
            </span>
            <span className="hidden font-mono text-[11px] text-muted min-[360px]:inline">
              {currencyCode} {currencySymbol}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onOpenSearch}
            aria-label="Search transactions"
            title="Search transactions"
            className="inline-flex h-8 w-8 items-center justify-center rounded-control text-muted transition-colors hover:bg-surface hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="sm:hidden">
            <StatusPill compact />
          </span>
          <span className="hidden sm:inline-flex">
            <StatusPill />
          </span>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}
