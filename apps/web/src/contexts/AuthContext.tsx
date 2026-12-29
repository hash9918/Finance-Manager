import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type {
  AuthResponse,
  LoginInput,
  LogoutResponse,
  RegisterInput,
  UserProfile,
} from '@finmanager/shared';
import {
  clearLocalDatabase,
  deleteQuarantinedDataForUser,
  ensureLocalDatabaseOwner,
} from '../db/database';
import { ApiError, apiFetch, subscribeRefreshState } from '../lib/apiClient';
import { stopSyncEngine } from '../sync/syncEngine';
import { AuthContext, type AuthStatus } from './useAuth';

const LAST_USER_STORAGE_KEY = 'finmanager-last-user';
const INITIAL_AUTH_TIMEOUT_MS = 12_000;
const MAX_RECOVERY_WINDOW_MS = 210_000;
const BASE_BACKOFF_MS = 2_000;
const MAX_BACKOFF_MS = 30_000;

const TEMPORARY_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const TEMPORARY_ERROR_CODES = new Set(['REQUEST_TIMEOUT', 'TEMPORARY_UNAVAILABLE']);

function readCachedUser(): UserProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LAST_USER_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as UserProfile;
  } catch {
    return null;
  }
}

function writeCachedUser(user: UserProfile | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (user) {
      window.localStorage.setItem(LAST_USER_STORAGE_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(LAST_USER_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function isDefinitiveAuthFailure(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    err.status === 401 &&
    err.code !== 'TEMPORARY_UNAVAILABLE'
  );
}

function isTemporaryAuthFailure(err: unknown): boolean {
  if (err instanceof ApiError) {
    return (
      TEMPORARY_HTTP_STATUSES.has(err.status) ||
      TEMPORARY_ERROR_CODES.has(err.code)
    );
  }
  if (err instanceof TypeError) {
    return true;
  }
  if (err instanceof DOMException && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
    return true;
  }
  return false;
}

function computeBackoffWithJitter(attempt: number): number {
  const exponential = Math.min(BASE_BACKOFF_MS * 2 ** attempt, MAX_BACKOFF_MS);
  const jitterFactor = 0.75 + Math.random() * 0.5;
  return Math.round(exponential * jitterFactor);
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const initialOffline = typeof navigator !== 'undefined' && !navigator.onLine;
  const initialCachedUser = initialOffline ? readCachedUser() : null;

  const [user, setUser] = useState<UserProfile | null>(initialCachedUser);
  const [status, setStatus] = useState<AuthStatus>(() => {
    if (initialOffline) {
      return 'offline';
    }
    return 'initializing';
  });
  const [retryExhausted, setRetryExhausted] = useState(false);

  const retryTimerRef = useRef<number | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const generationRef = useRef(0);
  const statusRef = useRef<AuthStatus>(status);
  statusRef.current = status;

  const cancelPendingChecks = useCallback(() => {
    generationRef.current += 1;
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  }, []);

  const verifySession = useCallback(
    async (attempt: number, recoveryStartAt: number = Date.now()) => {
      cancelPendingChecks();
      const generation = generationRef.current;

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const cached = readCachedUser();
        setUser(cached);
        setStatus('offline');
        setRetryExhausted(false);
        return;
      }

      if (attempt === 0) {
        setRetryExhausted(false);
        setStatus((prev) => (prev === 'authenticated' ? 'authenticated' : 'initializing'));
      }

      const controller =
        typeof AbortController !== 'undefined' ? new AbortController() : null;
      abortControllerRef.current = controller;

      try {
        const res = await apiFetch<AuthResponse>('/api/auth/me', {
          timeoutMs: INITIAL_AUTH_TIMEOUT_MS,
          ...(controller ? { signal: controller.signal } : {}),
        });

        if (generation !== generationRef.current) return;

        // Isolate IndexedDB before exposing authenticated components
        try {
          await ensureLocalDatabaseOwner(res.user.id);
        } catch {
          if (generation !== generationRef.current) return;
          setUser(null);
          setStatus('temporarily_unavailable');
          setRetryExhausted(true);
          return;
        }

        if (generation !== generationRef.current) return;

        writeCachedUser(res.user);
        setUser(res.user);
        setStatus('authenticated');
        setRetryExhausted(false);
      } catch (err) {
        if (generation !== generationRef.current || controller?.signal.aborted) {
          return;
        }

        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          const cached = readCachedUser();
          setUser(cached);
          setStatus('offline');
          setRetryExhausted(false);
          return;
        }

        if (isDefinitiveAuthFailure(err)) {
          writeCachedUser(null);
          setUser(null);
          setStatus('unauthenticated');
          setRetryExhausted(false);
          return;
        }

        // Preserve cachedUser on all non-definitive failures (timeouts, 5xx, 429, 403, network)
        setUser(null);
        setStatus('temporarily_unavailable');

        if (isTemporaryAuthFailure(err)) {
          const elapsed = Date.now() - recoveryStartAt;
          const remaining = MAX_RECOVERY_WINDOW_MS - elapsed;
          if (remaining > 0) {
            const delayMs = Math.min(computeBackoffWithJitter(attempt), remaining);
            retryTimerRef.current = window.setTimeout(() => {
              if (generation === generationRef.current) {
                void verifySession(attempt + 1, recoveryStartAt);
              }
            }, delayMs);
          } else {
            setRetryExhausted(true);
          }
          return;
        }

        // Non-retryable non-401 error (e.g. 403 CSRF/CORS): wait for manual retry without logout
        setRetryExhausted(true);
      }
    },
    [cancelPendingChecks],
  );

  useEffect(() => {
    const unsubscribeRefresh = subscribeRefreshState((refreshing) => {
      if (
        refreshing &&
        (statusRef.current === 'initializing' || statusRef.current === 'temporarily_unavailable')
      ) {
        setStatus('refreshing');
      }
    });

    void verifySession(0);

    const handleOnline = () => {
      if (
        statusRef.current === 'offline' ||
        statusRef.current === 'temporarily_unavailable'
      ) {
        void verifySession(0);
      }
    };

    const handleOffline = () => {
      const current = statusRef.current;
      if (
        current === 'authenticated' ||
        current === 'initializing' ||
        current === 'temporarily_unavailable' ||
        current === 'refreshing'
      ) {
        cancelPendingChecks();
        const cached = readCachedUser();
        setUser(cached);
        setStatus('offline');
        setRetryExhausted(false);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      unsubscribeRefresh();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      cancelPendingChecks();
    };
  }, [verifySession, cancelPendingChecks]);

  const retryAuth = useCallback(() => {
    void verifySession(0);
  }, [verifySession]);

  const loginMutation = useMutation({
    mutationFn: async (input: LoginInput) => {
      const res = await apiFetch<AuthResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      await ensureLocalDatabaseOwner(res.user.id);
      return res.user;
    },
    onSuccess: (nextUser) => {
      cancelPendingChecks();
      writeCachedUser(nextUser);
      setUser(nextUser);
      setStatus('authenticated');
      setRetryExhausted(false);
    },
  });

  const registerMutation = useMutation({
    mutationFn: async (input: RegisterInput) => {
      const res = await apiFetch<AuthResponse>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      await ensureLocalDatabaseOwner(res.user.id);
      return res.user;
    },
    onSuccess: (nextUser) => {
      cancelPendingChecks();
      writeCachedUser(nextUser);
      setUser(nextUser);
      setStatus('authenticated');
      setRetryExhausted(false);
    },
  });

  const logoutMutation = useMutation({
    mutationFn: async () => {
      cancelPendingChecks();
      stopSyncEngine();
      try {
        await apiFetch<LogoutResponse>('/api/auth/logout', { method: 'POST' });
      } finally {
        writeCachedUser(null);
        await clearLocalDatabase();
      }
    },
    onSettled: () => {
      queryClient.clear();
      setUser(null);
      setStatus('unauthenticated');
      setRetryExhausted(false);
    },
  });

  const login = useCallback(
    (input: LoginInput) => loginMutation.mutateAsync(input),
    [loginMutation],
  );

  const register = useCallback(
    (input: RegisterInput) => registerMutation.mutateAsync(input),
    [registerMutation],
  );

  const logout = useCallback(async () => {
    await logoutMutation.mutateAsync();
  }, [logoutMutation]);

  const deleteAccount = useCallback(async () => {
    const deletedUserId = user?.id;
    cancelPendingChecks();
    stopSyncEngine();
    await apiFetch<{ ok: true }>('/api/account', { method: 'DELETE' });
    writeCachedUser(null);
    await clearLocalDatabase();
    if (deletedUserId) {
      await deleteQuarantinedDataForUser(deletedUserId);
    }
    queryClient.clear();
    setUser(null);
    setStatus('unauthenticated');
    setRetryExhausted(false);
  }, [cancelPendingChecks, queryClient, user?.id]);

  const value = useMemo(
    () => ({
      user,
      status,
      isLoading: status === 'initializing' || status === 'refreshing',
      isOfflineSession: status === 'offline' && user !== null,
      retryExhausted,
      retryAuth,
      login,
      register,
      logout,
      deleteAccount,
    }),
    [user, status, retryExhausted, retryAuth, login, register, logout, deleteAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
