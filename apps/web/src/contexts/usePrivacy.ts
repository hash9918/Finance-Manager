import { createContext, useContext } from 'react';

export interface PrivacyContextValue {
  privacyBlur: boolean;
  togglePrivacyBlur: () => void;
}

export const PrivacyContext = createContext<PrivacyContextValue | null>(null);

export function usePrivacy(): PrivacyContextValue {
  const ctx = useContext(PrivacyContext);
  if (!ctx) {
    throw new Error('usePrivacy must be used within a PrivacyProvider');
  }
  return ctx;
}
