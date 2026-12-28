import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/useAuth';
import { Skeleton, SkeletonCard } from '../ui/Skeleton';

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, isLoading } = useAuth();
  const location = useLocation();
  const [showColdStartHint, setShowColdStartHint] = useState(false);

  useEffect(() => {
    if (!isLoading) {
      setShowColdStartHint(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setShowColdStartHint(true);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [isLoading]);

  if (isLoading) {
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
                Waking up the server &amp; loading your data… this can take a few seconds after idle.
              </p>
              <Link
                to="/login"
                className="inline-block text-xs font-medium text-indigo-400 hover:underline"
              >
                Go to Login page
              </Link>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  return <>{children}</>;
}
