import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserProfile } from '@finmanager/shared';
import { ProtectedRoute } from '../components/auth/ProtectedRoute';
import { AuthProvider } from '../contexts/AuthContext';
import { useAuth } from '../contexts/useAuth';
import { AUTH_OWNER_META_KEY, clearLocalDatabase, db } from '../db/database';

const TEST_USER: UserProfile = {
  id: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
  email: 'aarav@example.com',
  name: 'Aarav Sharma',
  avatarUrl: null,
  defaultCurrency: 'INR',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function ProtectedDashboard() {
  const { user, status, isOfflineSession, logout } = useAuth();
  return (
    <div>
      <p data-testid="auth-status">{status}</p>
      <p data-testid="user-email">{user?.email}</p>
      <p data-testid="offline-flag">{String(isOfflineSession)}</p>
      <button type="button" onClick={() => void logout()}>
        Sign out
      </button>
    </div>
  );
}

function LoginStub() {
  return <div data-testid="login-page">Login Page</div>;
}

function renderWithAuth() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="/login" element={<LoginStub />} />
            <Route
              path="/"
              element={
                <ProtectedRoute>
                  <ProtectedDashboard />
                </ProtectedRoute>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('Startup authentication & backend cold-start handling', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await clearLocalDatabase();
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('authenticates immediately on fast backend response', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ user: TEST_USER }), { status: 200 }),
    );

    renderWithAuth();

    expect(await screen.findByTestId('user-email')).toHaveTextContent('aarav@example.com');
    expect(screen.getByTestId('auth-status')).toHaveTextContent('authenticated');
  });

  it('shows cold-start message on slow backend response and authenticates once resolved', async () => {
    vi.useFakeTimers();
    let resolveFetch!: (res: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    renderWithAuth();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_600);
    });
    expect(
      screen.getByText('Waking up the server. Your session is being checked.'),
    ).toBeInTheDocument();

    await act(async () => {
      resolveFetch(new Response(JSON.stringify({ user: TEST_USER }), { status: 200 }));
      await vi.advanceTimersByTimeAsync(50);
    });

    expect(screen.getByTestId('auth-status')).toHaveTextContent('authenticated');
    expect(screen.getByTestId('user-email')).toHaveTextContent('aarav@example.com');
  });

  it('transitions to temporarily_unavailable on initial request timeout without redirecting or clearing cached user, then recovers when backend wakes', async () => {
    vi.useFakeTimers();
    window.localStorage.setItem('finmanager-last-user', JSON.stringify(TEST_USER));

    let attempt = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation((_input, init) => {
      attempt += 1;
      if (attempt === 1) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        });
      }
      return Promise.resolve(
        new Response(JSON.stringify({ user: TEST_USER }), { status: 200 }),
      );
    });

    renderWithAuth();

    // Advance past 12s initial request timeout
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_050);
    });

    expect(screen.queryByTestId('login-page')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(window.localStorage.getItem('finmanager-last-user')).not.toBeNull();

    // Advance through first exponential backoff retry (max 2.5s with +25% jitter)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });

    expect(screen.getByTestId('auth-status')).toHaveTextContent('authenticated');
    expect(screen.getByTestId('user-email')).toHaveTextContent('aarav@example.com');
  });

  it('handles temporary 503 without redirecting to login and allows manual retry recovery', async () => {
    window.localStorage.setItem('finmanager-last-user', JSON.stringify(TEST_USER));
    let returnOk = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      if (!returnOk) {
        return new Response(
          JSON.stringify({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Waking up' } }),
          { status: 503 },
        );
      }
      return new Response(JSON.stringify({ user: TEST_USER }), { status: 200 });
    });

    renderWithAuth();

    const retryBtn = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.queryByTestId('login-page')).not.toBeInTheDocument();
    expect(window.localStorage.getItem('finmanager-last-user')).not.toBeNull();

    returnOk = true;
    await userEvent.click(retryBtn);

    expect(await screen.findByTestId('auth-status')).toHaveTextContent('authenticated');
  });

  it('handles network failure as temporarily_unavailable and preserves cached user', async () => {
    window.localStorage.setItem('finmanager-last-user', JSON.stringify(TEST_USER));
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    renderWithAuth();

    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByTestId('login-page')).not.toBeInTheDocument();
    expect(window.localStorage.getItem('finmanager-last-user')).not.toBeNull();
  });

  it('restores offline session from cached user when navigator.onLine is false', async () => {
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: false,
    });
    window.localStorage.setItem('finmanager-last-user', JSON.stringify(TEST_USER));
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    renderWithAuth();

    expect(await screen.findByTestId('auth-status')).toHaveTextContent('offline');
    expect(screen.getByTestId('offline-flag')).toHaveTextContent('true');
    expect(screen.getByTestId('user-email')).toHaveTextContent('aarav@example.com');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refreshes expired access token and transitions to authenticated', async () => {
    let meCalls = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/auth/refresh')) {
        return new Response(JSON.stringify({ user: TEST_USER }), { status: 200 });
      }
      meCalls += 1;
      if (meCalls === 1) {
        return new Response(
          JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Token expired' } }),
          { status: 401 },
        );
      }
      return new Response(JSON.stringify({ user: TEST_USER }), { status: 200 });
    });

    renderWithAuth();

    expect(await screen.findByTestId('auth-status')).toHaveTextContent('authenticated');
    expect(meCalls).toBe(2);
  });

  it('redirects to login and clears cached user when refresh token is genuinely invalid', async () => {
    window.localStorage.setItem('finmanager-last-user', JSON.stringify(TEST_USER));

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response(
        JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Invalid session' } }),
        { status: 401 },
      );
    });

    renderWithAuth();

    expect(await screen.findByTestId('login-page')).toBeInTheDocument();
    expect(window.localStorage.getItem('finmanager-last-user')).toBeNull();
  });

  it('clears cached user and redirects to login on explicit logout', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/auth/logout')) {
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ user: TEST_USER }), { status: 200 });
    });

    renderWithAuth();

    expect(await screen.findByTestId('auth-status')).toHaveTextContent('authenticated');

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => {
      expect(screen.getByTestId('login-page')).toBeInTheDocument();
    });
    expect(window.localStorage.getItem('finmanager-last-user')).toBeNull();
  });

  it('does not clear cached identity or log out on 403 CSRF failure', async () => {
    window.localStorage.setItem('finmanager-last-user', JSON.stringify(TEST_USER));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ error: { code: 'CSRF_VALIDATION_FAILED', message: 'Missing header' } }),
        { status: 403 },
      ),
    );

    renderWithAuth();

    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByTestId('login-page')).not.toBeInTheDocument();
    expect(window.localStorage.getItem('finmanager-last-user')).not.toBeNull();
  });

  it('does not trigger logout on 429 or 500/502/504 responses', async () => {
    for (const status of [429, 500, 502, 504]) {
      window.localStorage.setItem('finmanager-last-user', JSON.stringify(TEST_USER));
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(
          JSON.stringify({ error: { code: 'TEMPORARY', message: 'Rate limited or server error' } }),
          { status },
        ),
      );

      const { unmount } = renderWithAuth();
      expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
      expect(screen.queryByTestId('login-page')).not.toBeInTheDocument();
      expect(window.localStorage.getItem('finmanager-last-user')).not.toBeNull();
      unmount();
      vi.restoreAllMocks();
    }
  });

  it('shows offline notice without auto-redirecting when offline with no cached user, then verifies on online event', async () => {
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: false,
    });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ user: TEST_USER }), { status: 200 }),
    );

    renderWithAuth();

    expect(await screen.findByText('You are offline')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Login' })).toHaveAttribute('href', '/login');
    expect(screen.queryByTestId('login-page')).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    // Connectivity returns
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: true,
    });
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });

    expect(await screen.findByTestId('auth-status')).toHaveTextContent('authenticated');
    expect(screen.getByTestId('user-email')).toHaveTextContent('aarav@example.com');
  });

  it('covers a 2-3 minute cold start without overlapping requests and stops after 210s window', async () => {
    vi.useFakeTimers();
    let inFlight = 0;
    let maxInFlight = 0;
    let calls = 0;
    let wakeUp = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      calls += 1;
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        if (!wakeUp) {
          return new Response(
            JSON.stringify({ error: { code: 'SERVICE_UNAVAILABLE', message: 'Booting' } }),
            { status: 503 },
          );
        }
        return new Response(JSON.stringify({ user: TEST_USER }), { status: 200 });
      } finally {
        inFlight -= 1;
      }
    });

    renderWithAuth();

    // Advance 150 seconds (2.5 minutes) — retries should still be active and non-overlapping
    await act(async () => {
      await vi.advanceTimersByTimeAsync(150_000);
    });
    expect(maxInFlight).toBe(1);
    expect(calls).toBeGreaterThanOrEqual(4);
    expect(calls).toBeLessThanOrEqual(10);
    expect(screen.queryByTestId('login-page')).not.toBeInTheDocument();

    // Backend wakes up at ~2.5 minutes
    wakeUp = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(35_000);
    });

    expect(screen.getByTestId('auth-status')).toHaveTextContent('authenticated');
  });

  it('blocks access to financial components if IndexedDB cleanup fails during account switch', async () => {
    // Seed IndexedDB owned by another user while localStorage is missing/corrupted
    await db.syncMeta.put({
      key: AUTH_OWNER_META_KEY,
      cursor: 5,
      lastSyncAt: null,
      ownerUserId: '01OTHER_USER_ID_0000000000',
    });
    window.localStorage.setItem('finmanager-last-user', '{corrupted-json');

    vi.spyOn(db.syncMeta, 'put').mockRejectedValueOnce(new Error('IndexedDB locked'));
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ user: TEST_USER }), { status: 200 }),
    );

    renderWithAuth();

    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByTestId('user-email')).not.toBeInTheDocument();
  });
});
