import { useEffect, useState, type ReactNode } from 'react';
import { SearchFilterDrawer } from '../search/SearchFilterDrawer';
import { QuickAddDrawer } from '../transactions/QuickAddDrawer';
import { BottomNav } from './BottomNav';
import { DesktopSidebar } from './DesktopSidebar';
import { MobileHeader } from './MobileHeader';

interface AppShellProps {
  children: ReactNode;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}

export function AppShell({ children }: AppShellProps) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [newTxOpen, setNewTxOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setNewTxOpen(false);
        setSearchOpen((prev) => !prev);
        return;
      }

      if (isEditableTarget(e.target)) return;

      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setSearchOpen(false);
        setNewTxOpen(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div className="relative flex min-h-dvh w-full max-w-full overflow-x-clip bg-canvas text-foreground">
      <DesktopSidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        onOpenSearch={() => setSearchOpen(true)}
        onNewTransaction={() => setNewTxOpen(true)}
      />

      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <MobileHeader onOpenSearch={() => setSearchOpen(true)} />

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-4 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] pl-safe pr-safe sm:px-6 sm:pt-5 lg:px-8 lg:pb-10 lg:pt-8">
          {children}
        </main>

        <BottomNav onNewTransaction={() => setNewTxOpen(true)} />
      </div>

      <SearchFilterDrawer open={searchOpen} onClose={() => setSearchOpen(false)} />
      <QuickAddDrawer open={newTxOpen} onClose={() => setNewTxOpen(false)} />
    </div>
  );
}
