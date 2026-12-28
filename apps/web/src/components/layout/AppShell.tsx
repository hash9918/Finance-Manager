import { useEffect, useState, type ReactNode } from 'react';
import { NewTransactionModal } from '../placeholders/NewTransactionModal';
import { SearchCommandModal } from '../placeholders/SearchCommandModal';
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
    <div className="relative flex min-h-dvh bg-canvas text-foreground">
      {/* Ambient radial background glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute -left-32 -top-32 h-96 w-96 rounded-full bg-indigo-500/10 blur-3xl dark:bg-indigo-500/15" />
        <div className="absolute -bottom-32 right-0 h-96 w-96 rounded-full bg-violet-600/10 blur-3xl dark:bg-violet-600/15" />
      </div>

      <DesktopSidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        onOpenSearch={() => setSearchOpen(true)}
        onNewTransaction={() => setNewTxOpen(true)}
      />

      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <MobileHeader />

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-10 lg:pt-8">
          {children}
        </main>

        <BottomNav onNewTransaction={() => setNewTxOpen(true)} />
      </div>

      <SearchCommandModal open={searchOpen} onClose={() => setSearchOpen(false)} />
      <NewTransactionModal open={newTxOpen} onClose={() => setNewTxOpen(false)} />
    </div>
  );
}
