import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/useAuth';
import { Skeleton, SkeletonCard } from '../ui/Skeleton';

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, status, retryExhausted, retryAuth } = useAuth();
  const location = useLocation();
  const [showColdStartHint, setShowColdStartHint] = useState(false);

  const isChecking = status === 'initializing' || status === 'refreshing';

  useEffect(() => {
    if (!isChecking) {
      setShowColdStartHint(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setShowColdStartHint(true);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [isChecking]);

  if (isChecking) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label="Loading FinManager"
        className="flex min-h-dvh bg-canvas text-foreground"
      >
        {/* Minimal sidebar shimmer on desktop */}
        <div className="hidden lg:flex lg:w-64 lg:flex-col lg:gap-4 lg:border-r lg:border-subtle lg:bg-card/70 lg:p-4">
          <div className="flex items-center gap-3">
            <Skeleton className="h-9 w-9 rounded-xl" />
            <div className="space-y-1.5">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-2.5 w-16" />
            </div>
          </div>
          <Skeleton className="h-10 w-full rounded-xl" />
          <div className="mt-2 space-y-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-9 w-full rounded-xl" />
            ))}
          </div>
        </div>

        {/* Main content shimmer */}
        <div className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-8 sm:px-6 lg:px-8">
          <div className="space-y-2">
            <Skeleton className="h-7 w-36" />
            <Skeleton className="h-4 w-64" />
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <SkeletonCard lines={2} className="lg:col-span-2" />
            <SkeletonCard lines={3} />
          </div>

          <SkeletonCard lines={4} />

          {showColdStartHint && (
            <div className="space-y-2 text-center">
              <p className="text-xs text-muted">
                Waking up the server. Your session is being checked.
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (status === 'temporarily_unavailable') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-4 text-center text-foreground"
      >
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-subtle bg-card p-6 shadow-xl dark:shadow-card-dark">
          <h1 className="text-base font-semibold tracking-tight">
            {retryExhausted
              ? 'Server is still waking up'
              : 'Waking up the server. Your session is being checked.'}
          </h1>
          <p className="text-xs text-muted">
            {retryExhausted
              ? 'The server did not respond in time. Your local data is safe — please retry.'
              : 'The backend is starting up after idle. Retrying automatically…'}
          </p>
          <div className="flex items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={retryAuth}
              className="rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 py-2 text-xs font-medium text-white shadow-glow-brand transition-opacity hover:opacity-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              Retry
            </button>
            <Link
              to="/login"
              className="rounded-xl border border-subtle bg-surface/60 px-4 py-2 text-xs font-medium text-foreground transition-colors hover:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              Go to Login
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (status === 'offline' && !user) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-4 text-center text-foreground"
      >
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-subtle bg-card p-6 shadow-xl dark:shadow-card-dark">
          <h1 className="text-base font-semibold tracking-tight">You are offline</h1>
          <p className="text-xs text-muted">
            Connect to the internet to verify your session or sign in.
          </p>
          <div className="flex items-center justify-center gap-3 pt-1">
            <Link
              to="/login"
              className="rounded-xl bg-gradient-to-r from-indigo-500 to-violet-600 px-4 py-2 text-xs font-medium text-white shadow-glow-brand transition-opacity hover:opacity-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              Go to Login
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (status === 'unauthenticated' || !user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  return <>{children}</>;
}
