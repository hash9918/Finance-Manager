import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, type ReactNode } from 'react';
import type {
  AuthResponse,
  LoginInput,
  LogoutResponse,
  RegisterInput,
  UserProfile,
} from '@finmanager/shared';
import { clearLocalDatabase } from '../db/database';
import { ApiError, apiFetch } from '../lib/apiClient';
import { stopSyncEngine } from '../sync/syncEngine';
import { AuthContext } from './useAuth';

const LAST_USER_STORAGE_KEY = 'finmanager-last-user';
const AUTH_QUERY_KEY = ['auth', 'me'] as const;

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

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const meQuery = useQuery<UserProfile | null>({
    queryKey: AUTH_QUERY_KEY,
    initialData: () => readCachedUser() ?? undefined,
    initialDataUpdatedAt: 0,
    retry: false,
    staleTime: 60 * 1000,
    queryFn: async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return readCachedUser();
      }

      try {
        const res = await apiFetch<AuthResponse>('/api/auth/me');
        writeCachedUser(res.user);
        return res.user;
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          writeCachedUser(null);
          return null;
        }
        // Network error / offline: keep previously established session if available
        return readCachedUser();
      }
    },
  });

  const loginMutation = useMutation({
    mutationFn: async (input: LoginInput) => {
      const res = await apiFetch<AuthResponse>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      return res.user;
    },
    onSuccess: (user) => {
      writeCachedUser(user);
      queryClient.setQueryData(AUTH_QUERY_KEY, user);
    },
  });

  const registerMutation = useMutation({
    mutationFn: async (input: RegisterInput) => {
      const res = await apiFetch<AuthResponse>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(input),
      });
      return res.user;
    },
    onSuccess: (user) => {
      writeCachedUser(user);
      queryClient.setQueryData(AUTH_QUERY_KEY, user);
    },
  });

  const logoutMutation = useMutation({
    mutationFn: async () => {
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
      queryClient.setQueryData(AUTH_QUERY_KEY, null);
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
    stopSyncEngine();
    await apiFetch<{ ok: true }>('/api/account', { method: 'DELETE' });
    writeCachedUser(null);
    await clearLocalDatabase();
    queryClient.clear();
    queryClient.setQueryData(AUTH_QUERY_KEY, null);
  }, [queryClient]);

  const isOfflineSession =
    typeof navigator !== 'undefined' && !navigator.onLine && meQuery.data !== null;

  const value = useMemo(
    () => ({
      user: meQuery.data ?? null,
      isLoading: meQuery.isLoading && meQuery.data === undefined,
      isOfflineSession,
      login,
      register,
      logout,
      deleteAccount,
    }),
    [meQuery.data, meQuery.isLoading, isOfflineSession, login, register, logout, deleteAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
