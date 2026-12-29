import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserProfile } from '@finmanager/shared';
import { AppRoutes } from '../App';
import { AuthProvider } from '../contexts/AuthContext';
import { PrivacyProvider } from '../contexts/PrivacyContext';
import { ThemeProvider } from '../contexts/ThemeContext';

const TEST_USER: UserProfile = {
  id: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
  email: 'aarav@example.com',
  name: 'Aarav Sharma',
  avatarUrl: null,
  defaultCurrency: 'INR',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function renderApp(initialPath = '/', authenticated = true) {
  window.localStorage.clear();
  if (authenticated) {
    window.localStorage.setItem('finmanager-last-user', JSON.stringify(TEST_USER));
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/api/sync/pull')) {
        return new Response(
          JSON.stringify({
            cursor: 0,
            changes: { categories: [], transactions: [], budgets: [], recurringRules: [] },
            hasMore: false,
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }
      if (url.includes('/api/sync/push')) {
        return new Response(JSON.stringify({ results: [], cursor: 0 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/categories')) {
        return new Response(JSON.stringify({ items: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('/api/transactions')) {
        return new Response(
          JSON.stringify({ items: [], total: 0, page: 1, limit: 20, totalPages: 0 }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }
      return new Response(JSON.stringify({ user: TEST_USER }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
  } else {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Auth required' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
  }

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <PrivacyProvider>
          <AuthProvider>
            <MemoryRouter initialEntries={[initialPath]}>
              <AppRoutes />
            </MemoryRouter>
          </AuthProvider>
        </PrivacyProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('AppShell & Auth Guard', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('redirects unauthenticated users to /login', async () => {
    renderApp('/', false);
    expect(await screen.findByRole('heading', { name: /sign in to finmanager/i })).toBeInTheDocument();
  });

  it('renders the Overview route when authenticated', async () => {
    renderApp('/', true);
    expect(await screen.findByRole('heading', { name: 'Overview' })).toBeInTheDocument();
  });

  it('toggles theme and persists to localStorage', async () => {
    const user = userEvent.setup();
    renderApp('/', true);

    const toggleButtons = await screen.findAllByRole('button', { name: /switch to light theme/i });
    const firstToggle = toggleButtons[0];
    expect(firstToggle).toBeDefined();
    if (!firstToggle) return;
    await user.click(firstToggle);

    expect(window.localStorage.getItem('finmanager-theme')).toBe('light');
    expect(document.documentElement.classList.contains('light')).toBe(true);
  });

  it('opens Quick Add drawer and Search modal with keyboard shortcuts N and Cmd/Ctrl+K', async () => {
    const user = userEvent.setup();
    renderApp('/', true);

    await screen.findByRole('heading', { name: 'Overview' });
    await user.keyboard('n');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Quick Add' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    await user.keyboard('{Control>}k{/Control}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/search description or tags/i)).toBeInTheDocument();
  });

  it('opens in a signed-in state when offline if a previous session exists in localStorage', async () => {
    const originalOnLine = navigator.onLine;
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });

    try {
      window.localStorage.clear();
      window.localStorage.setItem('finmanager-last-user', JSON.stringify(TEST_USER));
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });

      render(
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <PrivacyProvider>
              <AuthProvider>
                <MemoryRouter initialEntries={['/']}>
                  <AppRoutes />
                </MemoryRouter>
              </AuthProvider>
            </PrivacyProvider>
          </ThemeProvider>
        </QueryClientProvider>,
      );

      expect(await screen.findByRole('heading', { name: 'Overview' })).toBeInTheDocument();
    } finally {
      Object.defineProperty(navigator, 'onLine', {
        configurable: true,
        value: originalOnLine,
      });
    }
  });

  it('opens mobile and desktop account menus with user name, email, and Export & Backup link when avatar is tapped', async () => {
    const user = userEvent.setup();
    renderApp('/', true);

    // Mobile avatar trigger
    const mobileAvatarButton = await screen.findByRole('button', {
      name: 'Open mobile account menu',
    });
    await user.click(mobileAvatarButton);

    const mobileMenu = screen.getByRole('menu', { name: 'Account menu' });
    expect(mobileMenu).toBeInTheDocument();
    expect(mobileMenu).toHaveTextContent('Aarav Sharma');
    expect(mobileMenu).toHaveTextContent('aarav@example.com');
    expect(screen.getByRole('menuitem', { name: 'Export & Backup' })).toHaveAttribute(
      'href',
      '/portability',
    );

    // Close via Escape and test desktop avatar trigger
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu', { name: 'Account menu' })).not.toBeInTheDocument();

    const desktopAvatarButton = screen.getByRole('button', {
      name: 'Open desktop account menu',
    });
    await user.click(desktopAvatarButton);

    const desktopMenu = screen.getByRole('menu', { name: 'Account menu' });
    expect(desktopMenu).toBeInTheDocument();
    expect(desktopMenu).toHaveTextContent('Aarav Sharma');
    expect(desktopMenu).toHaveTextContent('aarav@example.com');
    expect(screen.getByRole('menuitem', { name: 'Export & Backup' })).toHaveAttribute(
      'href',
      '/portability',
    );
  });
});
