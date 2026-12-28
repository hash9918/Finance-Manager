import { createContext, useContext } from 'react';
import type { LoginInput, RegisterInput, UserProfile } from '@finmanager/shared';

export interface AuthContextValue {
  user: UserProfile | null;
  isLoading: boolean;
  isOfflineSession: boolean;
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
