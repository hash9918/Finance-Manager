export const API_BASE_URL = (import.meta.env['VITE_API_URL'] as string | undefined) ?? '';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const SKIP_REFRESH_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/refresh',
  '/api/auth/logout',
]);

const REFRESH_LOCK_NAME = 'finmanager-auth-refresh';
const REFRESH_CHANNEL_NAME = 'finmanager-auth-refresh';
const REFRESH_TIMEOUT_MS = 15_000;

type RefreshOutcome = 'ok' | 'auth_failed' | 'transient_failed';

interface RefreshBroadcastMessage {
  type: 'refresh-complete';
  ok: boolean;
  outcome: RefreshOutcome;
  completedAt: number;
}

let inflightRefresh: Promise<RefreshOutcome> | null = null;
let lastCrossTabRefresh: { outcome: 'ok' | 'auth_failed'; completedAt: number } | null = null;
let refreshChannel: BroadcastChannel | null = null;
const refreshListeners = new Set<(refreshing: boolean) => void>();

export function subscribeRefreshState(listener: (refreshing: boolean) => void): () => void {
  refreshListeners.add(listener);
  return () => {
    refreshListeners.delete(listener);
  };
}

function notifyRefreshListeners(refreshing: boolean): void {
  for (const listener of refreshListeners) {
    try {
      listener(refreshing);
    } catch {
      // Ignore listener errors
    }
  }
}

function getRefreshChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!refreshChannel) {
    refreshChannel = new BroadcastChannel(REFRESH_CHANNEL_NAME);
    refreshChannel.onmessage = (event: MessageEvent<unknown>) => {
      const data = event.data as Partial<RefreshBroadcastMessage> | null;
      if (
        !data ||
        data.type !== 'refresh-complete' ||
        typeof data.completedAt !== 'number'
      ) {
        return;
      }

      if (data.outcome === 'ok' || (data.outcome === undefined && data.ok === true)) {
        lastCrossTabRefresh = { outcome: 'ok', completedAt: data.completedAt };
      } else if (data.outcome === 'auth_failed') {
        lastCrossTabRefresh = { outcome: 'auth_failed', completedAt: data.completedAt };
      } else {
        // Transient failures or legacy ok:false messages clear cached state so retries are not poisoned.
        lastCrossTabRefresh = null;
      }
    };
  }
  return refreshChannel;
}

function broadcastRefreshResult(outcome: RefreshOutcome): void {
  const channel = getRefreshChannel();
  if (!channel) return;
  try {
    const message: RefreshBroadcastMessage = {
      type: 'refresh-complete',
      ok: outcome === 'ok',
      outcome,
      completedAt: Date.now(),
    };
    channel.postMessage(message);
  } catch {
    // Ignore BroadcastChannel errors (e.g. closed channel during tab teardown)
  }
}

async function executeRefreshRequest(): Promise<RefreshOutcome> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller
    ? setTimeout(() => {
        controller.abort();
      }, REFRESH_TIMEOUT_MS)
    : null;

  try {
    const res = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'X-Requested-With': 'FinManager',
      },
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (res.ok) return 'ok';
    if (res.status === 401) return 'auth_failed';
    return 'transient_failed';
  } catch {
    return 'transient_failed';
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }
}

async function runCoordinatedRefresh(): Promise<RefreshOutcome> {
  const waitStartedAt = Date.now();
  // Ensure listener is active before waiting on the lock so we observe peer broadcasts.
  getRefreshChannel();

  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (locks && typeof locks.request === 'function') {
    return locks.request(REFRESH_LOCK_NAME, { mode: 'exclusive' }, async () => {
      if (lastCrossTabRefresh && lastCrossTabRefresh.completedAt >= waitStartedAt) {
        const { outcome } = lastCrossTabRefresh;
        lastCrossTabRefresh = null;
        return outcome;
      }

      lastCrossTabRefresh = null;
      const outcome = await executeRefreshRequest();
      broadcastRefreshResult(outcome);
      return outcome;
    });
  }

  const outcome = await executeRefreshRequest();
  broadcastRefreshResult(outcome);
  return outcome;
}

function isReplayableBody(body: RequestInit['body']): boolean {
  if (body == null) return true;
  if (typeof ReadableStream !== 'undefined' && body instanceof ReadableStream) {
    return false;
  }
  return true;
}

async function attemptSilentRefresh(): Promise<RefreshOutcome> {
  if (inflightRefresh) {
    return inflightRefresh;
  }

  notifyRefreshListeners(true);
  inflightRefresh = runCoordinatedRefresh().finally(() => {
    inflightRefresh = null;
    notifyRefreshListeners(false);
  });

  return inflightRefresh;
}

export interface ApiFetchOptions extends RequestInit {
  timeoutMs?: number;
}

export async function apiFetch<T>(path: string, init: ApiFetchOptions = {}): Promise<T> {
  const { timeoutMs, ...requestInit } = init;
  const method = (requestInit.method ?? 'GET').toUpperCase();
  const headers = new Headers(requestInit.headers);

  if (requestInit.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (MUTATING_METHODS.has(method)) {
    headers.set('X-Requested-With', 'FinManager');
  }

  const doFetch = async () => {
    const controller =
      timeoutMs !== undefined && typeof AbortController !== 'undefined'
        ? new AbortController()
        : null;
    const timeoutId =
      controller && timeoutMs !== undefined
        ? setTimeout(() => {
            controller.abort();
          }, timeoutMs)
        : null;

    if (controller && requestInit.signal) {
      if (requestInit.signal.aborted) {
        controller.abort();
      } else {
        requestInit.signal.addEventListener('abort', () => controller.abort(), { once: true });
      }
    }

    try {
      return await fetch(`${API_BASE_URL}${path}`, {
        ...requestInit,
        method,
        headers,
        credentials: 'include',
        ...(controller ? { signal: controller.signal } : {}),
      });
    } catch (err) {
      if (
        controller?.signal.aborted &&
        !requestInit.signal?.aborted
      ) {
        throw new ApiError(504, 'REQUEST_TIMEOUT', 'Request timed out');
      }
      throw err;
    } finally {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
    }
  };

  let response = await doFetch();
  const pathname = path.split('?')[0] ?? path;

  if (
    response.status === 401 &&
    !SKIP_REFRESH_PATHS.has(pathname) &&
    isReplayableBody(requestInit.body)
  ) {
    const refreshOutcome = await attemptSilentRefresh();
    if (refreshOutcome === 'ok') {
      response = await doFetch();
    } else if (refreshOutcome === 'transient_failed') {
      throw new ApiError(
        503,
        'TEMPORARY_UNAVAILABLE',
        'Authentication service temporarily unavailable',
      );
    }
  }

  if (!response.ok) {
    let code = 'REQUEST_FAILED';
    let message = `Request failed with status ${response.status}`;
    try {
      const body = (await response.json()) as {
        error?: { code?: string; message?: string };
      };
      if (body.error?.code) code = body.error.code;
      if (body.error?.message) message = body.error.message;
    } catch {
      // Ignore JSON parse errors on error responses
    }
    throw new ApiError(response.status, code, message);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}
