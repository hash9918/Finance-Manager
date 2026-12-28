import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { PrivacyContext } from './usePrivacy';

const PRIVACY_STORAGE_KEY = 'finmanager-privacy-blur';

function readInitialPrivacy(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(PRIVACY_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function PrivacyProvider({ children }: { children: ReactNode }) {
  const [privacyBlur, setPrivacyBlur] = useState<boolean>(readInitialPrivacy);

  useEffect(() => {
    try {
      window.localStorage.setItem(PRIVACY_STORAGE_KEY, String(privacyBlur));
    } catch {
      // Ignore storage errors
    }
  }, [privacyBlur]);

  const togglePrivacyBlur = useCallback(() => {
    setPrivacyBlur((prev) => !prev);
  }, []);

  const value = useMemo(
    () => ({ privacyBlur, togglePrivacyBlur }),
    [privacyBlur, togglePrivacyBlur],
  );

  return <PrivacyContext.Provider value={value}>{children}</PrivacyContext.Provider>;
}
