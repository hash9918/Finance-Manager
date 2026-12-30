import { CURRENCY_CONFIG, type UserProfile } from '@finmanager/shared';
import { ChevronUp, LogOut, Settings } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { UserAvatar } from '../ui/UserAvatar';

interface AccountMenuProps {
  user: UserProfile;
  onLogout: () => void;
  placement?: 'bottom' | 'top';
  showDetailsInTrigger?: boolean;
  triggerAriaLabel?: string;
}

export function AccountMenu({
  user,
  onLogout,
  placement = 'bottom',
  showDetailsInTrigger = false,
  triggerAriaLabel = 'Open account menu',
}: AccountMenuProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const currencyCode = user.defaultCurrency;
  const currencySymbol = CURRENCY_CONFIG[currencyCode].symbol;

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mousedown', handlePointerDown);
    };
  }, [open]);

  const menuPositionClass =
    placement === 'top' ? 'bottom-full left-0 mb-2' : 'left-0 top-11';

  return (
    <div ref={containerRef} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={triggerAriaLabel}
        aria-expanded={open}
        aria-haspopup="menu"
        className={`flex min-w-0 items-center gap-2.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60 ${
          showDetailsInTrigger
            ? 'w-full rounded-control p-1.5 hover:bg-surface'
            : 'rounded-full hover:opacity-90'
        }`}
      >
        <UserAvatar user={user} sizeClass={showDetailsInTrigger ? 'h-8 w-8 text-xs' : 'h-7 w-7 text-[11px]'} />
        {showDetailsInTrigger && (
          <>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-foreground leading-tight">
                {user.name}
              </p>
              <p className="truncate text-[11px] text-muted leading-tight mt-0.5">
                {user.email}
              </p>
            </div>
            <ChevronUp
              className={`h-3.5 w-3.5 shrink-0 text-muted transition-transform duration-150 ${
                open ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </>
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Account menu"
          className={`absolute ${menuPositionClass} z-40 w-60 rounded-2xl border border-subtle bg-card p-2 shadow-lg dark:shadow-card-dark`}
        >
          <div className="flex items-center gap-2.5 border-b border-subtle px-2 pb-2.5 pt-1">
            <UserAvatar user={user} sizeClass="h-8 w-8 text-xs" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground leading-tight">
                {user.name}
              </p>
              <p className="truncate text-xs text-muted leading-tight mt-0.5">
                {user.email}
              </p>
              <p className="mt-1 font-mono text-[10px] text-muted">
                {currencyCode} {currencySymbol}
              </p>
            </div>
          </div>

          <div className="mt-1.5 space-y-0.5">
            <Link
              to="/settings"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60"
            >
              <Settings className="h-4 w-4 text-muted" aria-hidden="true" />
              <span>Settings</span>
            </Link>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onLogout();
              }}
              className="flex w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-sm font-medium text-rose-600 transition-colors hover:bg-rose-500/10 dark:text-rose-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/60"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
