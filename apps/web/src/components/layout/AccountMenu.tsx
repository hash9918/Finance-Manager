import { CURRENCY_CONFIG, type UserProfile } from '@finmanager/shared';
import { Download, LogOut } from 'lucide-react';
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
    placement === 'top' ? 'bottom-full left-0 mb-2' : 'left-0 top-12';

  return (
    <div ref={containerRef} className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={triggerAriaLabel}
        aria-expanded={open}
        aria-haspopup="menu"
        className={`flex min-w-0 items-center gap-2.5 text-left transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
          showDetailsInTrigger ? 'w-full rounded-xl p-1' : 'rounded-full'
        }`}
      >
        <UserAvatar user={user} />
        {showDetailsInTrigger && (
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-foreground">{user.name}</p>
            <p className="truncate text-[11px] text-muted">{user.email}</p>
          </div>
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Account menu"
          className={`absolute ${menuPositionClass} z-40 w-64 rounded-2xl border border-subtle bg-card p-3 shadow-xl dark:shadow-card-dark`}
        >
          <div className="flex items-center gap-2.5 border-b border-subtle pb-3">
            <UserAvatar user={user} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">{user.name}</p>
              <p className="truncate text-xs text-muted">{user.email}</p>
              <p className="mt-0.5 font-mono text-[11px] text-muted">
                {currencyCode} {currencySymbol}
              </p>
            </div>
          </div>

          <div className="mt-2 space-y-1">
            <Link
              to="/portability"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-foreground transition-colors hover:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <Download className="h-4 w-4 text-indigo-400" aria-hidden="true" />
              <span>Export &amp; Backup</span>
            </Link>

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onLogout();
              }}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-rose-400 transition-colors hover:bg-rose-500/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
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
