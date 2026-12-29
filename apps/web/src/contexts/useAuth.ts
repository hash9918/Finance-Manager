import { createContext, useContext } from 'react';
import type { LoginInput, RegisterInput, UserProfile } from '@finmanager/shared';

export type AuthStatus =
  | 'initializing'
  | 'authenticated'
  | 'unauthenticated'
  | 'temporarily_unavailable'
  | 'offline'
  | 'refreshing';

export interface AuthContextValue {
  user: UserProfile | null;
  status: AuthStatus;
  isLoading: boolean;
  isOfflineSession: boolean;
  retryExhausted: boolean;
  retryAuth: () => void;
  login: (input: LoginInput) => Promise<UserProfile>;
  register: (input: RegisterInput) => Promise<UserProfile>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
