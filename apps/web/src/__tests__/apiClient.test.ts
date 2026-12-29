import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class MockBroadcastChannel {
  public static instances: MockBroadcastChannel[] = [];
  public readonly name: string;
  public onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  public readonly postedMessages: unknown[] = [];

  constructor(name: string) {
    this.name = name;
    MockBroadcastChannel.instances.push(this);
  }

  postMessage(data: unknown): void {
    this.postedMessages.push(data);
    for (const peer of MockBroadcastChannel.instances) {
      if (peer !== this && peer.name === this.name && peer.onmessage) {
        peer.onmessage({ data } as MessageEvent<unknown>);
      }
    }
  }

  close(): void {
    // no-op
  }
}

class MockLockManager {
  private readonly queues = new Map<string, Promise<unknown>>();
  public requestCount = 0;

  request<T>(
    name: string,
    _options: LockOptions,
    callback: () => Promise<T>,
  ): Promise<T> {
    this.requestCount += 1;
    const prev = this.queues.get(name) ?? Promise.resolve();
    const next = prev.then(
      () => callback(),
      () => callback(),
    );
    const settled = next.then(
      () => undefined,
      () => undefined,
    );
    this.queues.set(name, settled);
    return next;
  }
}

describe('apiClient cross-tab refresh coordination', () => {
  beforeEach(() => {
    vi.resetModules();
    MockBroadcastChannel.instances = [];
    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('deduplicates simultaneous 401 responses in the same tab and preserves method, headers, and body on retry', async () => {
    const lockManager = new MockLockManager();
    vi.stubGlobal('navigator', { locks: lockManager });

    let refreshCount = 0;
    const itemCallCounts = new Map<string, number>();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/api/auth/refresh')) {
          refreshCount += 1;
          return new Response(JSON.stringify({ user: { id: 'u1' } }), { status: 200 });
        }

        const count = (itemCallCounts.get(url) ?? 0) + 1;
        itemCallCounts.set(url, count);

        if (count === 1) {
          return new Response(
            JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }),
            { status: 401 },
          );
        }

        const headers = new Headers(init?.headers);
        return new Response(
          JSON.stringify({
            ok: true,
            method: init?.method,
            csrf: headers.get('X-Requested-With'),
            body: init?.body,
          }),
          { status: 200 },
        );
      }),
    );

    const { apiFetch } = await import('../lib/apiClient');

    const [res1, res2] = await Promise.all([
      apiFetch<{ ok: boolean; method: string; csrf: string; body: string }>('/api/transactions', {
        method: 'POST',
        body: JSON.stringify({ amountMinor: 5000 }),
      }),
      apiFetch<{ ok: boolean; method: string; csrf: string; body: string }>('/api/budgets', {
        method: 'PATCH',
        body: JSON.stringify({ limitMinor: 10000 }),
      }),
    ]);

    expect(refreshCount).toBe(1);
    expect(lockManager.requestCount).toBe(1);
    expect(res1).toEqual({
      ok: true,
      method: 'POST',
      csrf: 'FinManager',
      body: JSON.stringify({ amountMinor: 5000 }),
    });
    expect(res2).toEqual({
      ok: true,
      method: 'PATCH',
      csrf: 'FinManager',
      body: JSON.stringify({ limitMinor: 10000 }),
    });
  });

  it('coordinates two independent apiClient instances via queuing Web Locks and BroadcastChannel', async () => {
    const lockManager = new MockLockManager();
    vi.stubGlobal('navigator', { locks: lockManager });

    const tabA = await import('../lib/apiClient');
    vi.resetModules();
    const tabB = await import('../lib/apiClient');

    let refreshCount = 0;
    let tabATokenValid = false;
    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/api/auth/refresh')) {
          refreshCount += 1;
          await refreshGate;
          tabATokenValid = true;
          return new Response('{}', { status: 200 });
        }
        if (!tabATokenValid) {
          return new Response('{}', { status: 401 });
        }
        return new Response(JSON.stringify({ url }), { status: 200 });
      }),
    );

    const reqA = tabA.apiFetch<{ url: string }>('/api/tab-a');
    const reqB = tabB.apiFetch<{ url: string }>('/api/tab-b');

    // Allow both tabs to hit 401 and enter the lock queue (tabA holds lock, tabB waits)
    await vi.waitFor(() => {
      expect(refreshCount).toBe(1);
      expect(lockManager.requestCount).toBe(2);
    });

    releaseRefresh();

    const [resA, resB] = await Promise.all([reqA, reqB]);
    expect(resA.url).toContain('/api/tab-a');
    expect(resB.url).toContain('/api/tab-b');
    // tabB consumed tabA's BroadcastChannel message and skipped a redundant /api/auth/refresh
    expect(refreshCount).toBe(1);
  });

  it('does not skip refresh when a BroadcastChannel success message is stale (completed before waitStartedAt)', async () => {
    const lockManager = new MockLockManager();
    vi.stubGlobal('navigator', { locks: lockManager });

    const tabA = await import('../lib/apiClient');
    vi.resetModules();
    const tabB = await import('../lib/apiClient');

    let refreshCount = 0;
    const seenUrls = new Set<string>();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/api/auth/refresh')) {
          refreshCount += 1;
          return new Response('{}', { status: 200 });
        }
        if (!seenUrls.has(url)) {
          seenUrls.add(url);
          return new Response('{}', { status: 401 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    const nowSpy = vi.spyOn(Date, 'now');

    // t = 500: tabB refreshes once, initializing its BroadcastChannel listener
    nowSpy.mockReturnValue(500);
    await tabB.apiFetch('/api/tab-b-init');
    expect(refreshCount).toBe(1);

    // t = 1_000: tabA refreshes and broadcasts { outcome: 'ok', completedAt: 1_000 } to tabB
    nowSpy.mockReturnValue(1_000);
    await tabA.apiFetch('/api/tab-a');
    expect(refreshCount).toBe(2);

    // t = 1_500: tabB gets a new 401 (< 2000ms after tabA's refresh) — stale broadcast MUST NOT skip refresh
    nowSpy.mockReturnValue(1_500);
    await tabB.apiFetch('/api/tab-b-next');
    expect(refreshCount).toBe(3);
  });

  it('shares definitive 401 refresh failure with concurrently queued tabs without poisoning future refreshes', async () => {
    const lockManager = new MockLockManager();
    vi.stubGlobal('navigator', { locks: lockManager });

    const tabA = await import('../lib/apiClient');
    vi.resetModules();
    const tabB = await import('../lib/apiClient');

    let refreshCount = 0;
    let allowRefreshSuccess = false;
    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/api/auth/refresh')) {
          refreshCount += 1;
          if (!allowRefreshSuccess) {
            await refreshGate;
            return new Response(
              JSON.stringify({ error: { code: 'TOKEN_REUSE_DETECTED', message: 'Revoked' } }),
              { status: 401 },
            );
          }
          return new Response('{}', { status: 200 });
        }
        if (allowRefreshSuccess && url.endsWith('/api/after-relogin-ok')) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(
          JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } }),
          { status: 401 },
        );
      }),
    );

    const reqA = tabA.apiFetch('/api/a');
    const reqB = tabB.apiFetch('/api/b');

    await vi.waitFor(() => {
      expect(refreshCount).toBe(1);
      expect(lockManager.requestCount).toBe(2);
    });

    releaseRefresh();

    await expect(reqA).rejects.toBeInstanceOf(tabA.ApiError);
    await expect(reqB).rejects.toBeInstanceOf(tabB.ApiError);
    // Queued tabB shared tabA's definitive auth_failed outcome instead of calling /api/auth/refresh again
    expect(refreshCount).toBe(1);

    // After re-login, a subsequent 401 in tabB is NOT poisoned and refreshes normally
    allowRefreshSuccess = true;
    let retried = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/api/auth/refresh')) {
          refreshCount += 1;
          return new Response('{}', { status: 200 });
        }
        if (!retried) {
          retried = true;
          return new Response('{}', { status: 401 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    await expect(tabB.apiFetch<{ ok: boolean }>('/api/recovered')).resolves.toEqual({ ok: true });
    expect(refreshCount).toBe(2);
  });

  it('handles network failures and timeouts without poisoning subsequent refresh attempts', async () => {
    vi.useFakeTimers();
    const lockManager = new MockLockManager();
    vi.stubGlobal('navigator', { locks: lockManager });

    let mode: 'network-error' | 'timeout' | 'ok' = 'network-error';
    let refreshCount = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/api/auth/refresh')) {
          refreshCount += 1;
          if (mode === 'network-error') {
            throw new TypeError('Failed to fetch');
          }
          if (mode === 'timeout') {
            return new Promise<Response>((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () => {
                reject(new DOMException('Aborted', 'AbortError'));
              });
            });
          }
          return new Response('{}', { status: 200 });
        }
        if (mode === 'ok' && url.endsWith('/api/ok-after-recovery')) {
          return new Response(JSON.stringify({ recovered: true }), { status: 200 });
        }
        return new Response(
          JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Expired' } }),
          { status: 401 },
        );
      }),
    );

    const { apiFetch, ApiError } = await import('../lib/apiClient');

    // 1. Network error on refresh
    await expect(apiFetch('/api/fail-net')).rejects.toBeInstanceOf(ApiError);
    expect(refreshCount).toBe(1);

    // 2. Timeout (15s AbortController) on refresh
    mode = 'timeout';
    const timeoutPromise = apiFetch('/api/fail-timeout');
    const rejectionAssertion = expect(timeoutPromise).rejects.toBeInstanceOf(ApiError);
    await vi.advanceTimersByTimeAsync(15_000);
    await rejectionAssertion;
    expect(refreshCount).toBe(2);

    // 3. Subsequent refresh succeeds (not poisoned by transient failures)
    mode = 'ok';
    let firstAttempt = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/api/auth/refresh')) {
          refreshCount += 1;
          return new Response('{}', { status: 200 });
        }
        if (firstAttempt) {
          firstAttempt = false;
          return new Response('{}', { status: 401 });
        }
        return new Response(JSON.stringify({ recovered: true }), { status: 200 });
      }),
    );

    await expect(apiFetch<{ recovered: boolean }>('/api/ok-after-recovery')).resolves.toEqual({
      recovered: true,
    });
    expect(refreshCount).toBe(3);
  });

  it('does not replay non-replayable ReadableStream request bodies on 401', async () => {
    vi.stubGlobal('navigator', {});
    let refreshCount = 0;
    let uploadCalls = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/api/auth/refresh')) {
          refreshCount += 1;
          return new Response('{}', { status: 200 });
        }
        uploadCalls += 1;
        return new Response(
          JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Token expired' } }),
          { status: 401 },
        );
      }),
    );

    const { apiFetch, ApiError } = await import('../lib/apiClient');
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3]));
        controller.close();
      },
    });

    await expect(
      apiFetch('/api/upload', {
        method: 'POST',
        body: stream,
      }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'UNAUTHORIZED',
    });

    expect(uploadCalls).toBe(1);
    expect(refreshCount).toBe(0);
    await expect(apiFetch('/api/upload', { method: 'POST', body: stream })).rejects.toBeInstanceOf(
      ApiError,
    );
  });

  it('broadcasts only boolean status, outcome, and timestamp without any tokens or secrets', async () => {
    vi.stubGlobal('navigator', {});
    let first = true;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/api/auth/refresh')) {
          return new Response('{}', { status: 200 });
        }
        if (first) {
          first = false;
          return new Response('{}', { status: 401 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    const { apiFetch } = await import('../lib/apiClient');
    const res = await apiFetch<{ ok: boolean }>('/api/test-fallback');
    expect(res).toEqual({ ok: true });

    const channel = MockBroadcastChannel.instances[0];
    expect(channel?.postedMessages).toHaveLength(1);
    const msg = channel?.postedMessages[0] as Record<string, unknown>;
    expect(Object.keys(msg).sort()).toEqual(['completedAt', 'ok', 'outcome', 'type']);
    expect(msg.type).toBe('refresh-complete');
    expect(msg.ok).toBe(true);
    expect(msg.outcome).toBe('ok');
  });

  it('prevents infinite refresh loops when retry still returns 401 or on auth endpoints', async () => {
    vi.stubGlobal('navigator', {});
    let refreshCount = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/api/auth/refresh')) {
          refreshCount += 1;
          return new Response('{}', { status: 200 });
        }
        return new Response(
          JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'Still unauthorized' } }),
          { status: 401 },
        );
      }),
    );

    const { apiFetch, ApiError } = await import('../lib/apiClient');

    await expect(apiFetch('/api/protected')).rejects.toBeInstanceOf(ApiError);
    expect(refreshCount).toBe(1);

    await expect(apiFetch('/api/auth/login', { method: 'POST' })).rejects.toBeInstanceOf(ApiError);
    expect(refreshCount).toBe(1);
  });
});
