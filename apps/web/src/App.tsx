import { lazy, Suspense, useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { AppShell } from './components/layout/AppShell';
import { InstallPromptBanner } from './components/pwa/InstallPromptBanner';
import { PwaUpdateToast } from './components/pwa/PwaUpdateToast';
import { SkeletonCard } from './components/ui/Skeleton';
import { AuthProvider } from './contexts/AuthContext';
import { PrivacyProvider } from './contexts/PrivacyContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { useAuth } from './contexts/useAuth';
import { useTheme } from './contexts/useTheme';
import { useMobileKeyboardViewport } from './hooks/useMobileKeyboardViewport';
import { processDueRecurringRules } from './hooks/useRecurringRules';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { RegisterPage } from './pages/RegisterPage';
import { startSyncEngine } from './sync/syncEngine';

const LazyCalendarPage = lazy(() =>
  import('./pages/CalendarPage').then((m) => ({ default: m.CalendarPage })),
);
const LazyAnalyticsPage = lazy(() =>
  import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })),
);
const LazyManagePage = lazy(() =>
  import('./pages/ManagePage').then((m) => ({ default: m.ManagePage })),
);
const LazyPortabilityPage = lazy(() =>
  import('./pages/PortabilityPage').then((m) => ({ default: m.PortabilityPage })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
    mutations: {
      networkMode: 'always',
    },
  },
});

function ThemedToaster() {
  const { theme } = useTheme();
  return <Toaster theme={theme} position="top-right" richColors closeButton />;
}

function SyncManager() {
  const { user } = useAuth();
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    void processDueRecurringRules(userId);
    return startSyncEngine(userId);
  }, [userId]);

  return null;
}

function RouteFallback() {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <SkeletonCard lines={4} />
      <SkeletonCard lines={4} />
    </div>
  );
}

function ProtectedShell() {
  return (
    <ProtectedRoute>
      <SyncManager />
      <AppShell>
        <Suspense fallback={<RouteFallback />}>
          <Outlet />
        </Suspense>
      </AppShell>
    </ProtectedRoute>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />

      <Route element={<ProtectedShell />}>
        <Route path="/" element={<OverviewPage />} />
        <Route path="/calendar" element={<LazyCalendarPage />} />
        <Route path="/analytics" element={<LazyAnalyticsPage />} />
        <Route path="/manage" element={<LazyManagePage />} />
        <Route path="/budgets" element={<Navigate to="/manage?tab=budgets" replace />} />
        <Route path="/categories" element={<Navigate to="/manage?tab=categories" replace />} />
        <Route path="/recurring" element={<Navigate to="/manage?tab=recurring" replace />} />
        <Route path="/settings" element={<LazyPortabilityPage />} />
        <Route path="/account" element={<Navigate to="/settings" replace />} />
        <Route path="/portability" element={<Navigate to="/settings?tab=portability" replace />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  useMobileKeyboardViewport();

  return (
    <MotionConfig reducedMotion="user">
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <PrivacyProvider>
            <AuthProvider>
              <BrowserRouter>
                <AppRoutes />
                <ThemedToaster />
                <PwaUpdateToast />
                <InstallPromptBanner />
              </BrowserRouter>
            </AuthProvider>
          </PrivacyProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </MotionConfig>
  );
}

export default App;
