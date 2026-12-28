import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, Share, Smartphone, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'finmanager-install-dismissed';

function isIosSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isStandalone =
    'standalone' in navigator && (navigator as { standalone?: boolean }).standalone === true;
  return isIos && !isStandalone;
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(display-mode: standalone)').matches;
}

export function InstallPromptBanner() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosPrompt, setShowIosPrompt] = useState(false);
  const [iosSheetOpen, setIosSheetOpen] = useState(false);
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(DISMISS_KEY) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (dismissed || isStandaloneMode()) return;

    if (isIosSafari()) {
      setShowIosPrompt(true);
      return;
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, [dismissed]);

  const dismiss = () => {
    setDismissed(true);
    setDeferredPrompt(null);
    setShowIosPrompt(false);
    try {
      window.localStorage.setItem(DISMISS_KEY, 'true');
    } catch {
      // Ignore storage errors
    }
  };

  const handleAndroidInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      dismiss();
    } else {
      setDeferredPrompt(null);
    }
  };

  if (dismissed || (!deferredPrompt && !showIosPrompt)) {
    return null;
  }

  return (
    <>
      <div className="fixed bottom-20 right-4 z-40 lg:bottom-5">
        <div className="flex items-center gap-2.5 rounded-2xl border border-subtle bg-card/95 px-3.5 py-2.5 shadow-xl backdrop-blur-xl">
          <Smartphone className="h-4 w-4 shrink-0 text-indigo-400" aria-hidden="true" />
          <span className="text-xs font-medium text-foreground">
            {showIosPrompt ? 'Install on iPhone' : 'Install FinManager'}
          </span>
          {showIosPrompt ? (
            <button
              type="button"
              onClick={() => setIosSheetOpen(true)}
              className="rounded-lg bg-indigo-500 px-2.5 py-1 text-[11px] font-semibold text-white"
            >
              How to
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleAndroidInstall()}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-500 px-2.5 py-1 text-[11px] font-semibold text-white"
            >
              <Download className="h-3 w-3" aria-hidden="true" />
              Install
            </button>
          )}
          <button
            type="button"
            onClick={dismiss}
            aria-label="Dismiss install prompt"
            className="rounded-md p-1 text-muted hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <AnimatePresence>
        {iosSheetOpen && (
          <div
            className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIosSheetOpen(false)}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              className="relative z-10 w-full max-w-sm rounded-t-3xl border border-subtle bg-card p-6 pb-8 shadow-2xl sm:rounded-2xl"
            >
              <div className="flex items-center justify-between">
                <h2 id="ios-install-title" className="text-base font-semibold text-foreground">
                  Add to Home Screen
                </h2>
                <button
                  type="button"
                  onClick={() => setIosSheetOpen(false)}
                  aria-label="Close instructions"
                  className="rounded-lg p-1 text-muted hover:text-foreground"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <ol className="mt-4 space-y-3 text-xs text-muted">
                <li className="flex items-center gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-500/15 font-mono text-[11px] font-bold text-indigo-400">
                    1
                  </span>
                  <span>
                    Tap the <Share className="mx-0.5 inline h-3.5 w-3.5 text-foreground" />{' '}
                    <strong className="text-foreground">Share</strong> button in Safari&apos;s
                    toolbar.
                  </span>
                </li>
                <li className="flex items-center gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-500/15 font-mono text-[11px] font-bold text-indigo-400">
                    2
                  </span>
                  <span>
                    Scroll down and tap{' '}
                    <strong className="text-foreground">Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-center gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-500/15 font-mono text-[11px] font-bold text-indigo-400">
                    3
                  </span>
                  <span>
                    Tap <strong className="text-foreground">Add</strong> to launch FinManager
                    full-screen offline.
                  </span>
                </li>
              </ol>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
