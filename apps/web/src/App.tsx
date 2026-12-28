import { lazy, Suspense, useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { AppShell } from './components/layout/AppShell';
import { PwaUpdateToast } from './components/pwa/PwaUpdateToast';
import { AuthProvider } from './contexts/AuthContext';
import { PrivacyProvider } from './contexts/PrivacyContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { useAuth } from './contexts/useAuth';
import { useTheme } from './contexts/useTheme';
import { SkeletonCard } from './components/ui/Skeleton';
import { startSyncEngine } from './sync/syncEngine';
import { BudgetsPage } from './pages/BudgetsPage';
import { CalendarPage } from './pages/CalendarPage';
import { CategoriesPage } from './pages/CategoriesPage';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { PortabilityPage } from './pages/PortabilityPage';
import { RegisterPage } from './pages/RegisterPage';

const LazyAnalyticsPage = lazy(() =>
  import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })),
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
    return startSyncEngine(userId);
  }, [userId]);

  return null;
}

function ProtectedShell() {
  return (
    <ProtectedRoute>
      <SyncManager />
      <AppShell>
        <Outlet />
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
        <Route path="/calendar" element={<CalendarPage />} />
        <Route
          path="/analytics"
          element={
            <Suspense
              fallback={
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <SkeletonCard lines={4} />
                  <SkeletonCard lines={4} />
                </div>
              }
            >
              <LazyAnalyticsPage />
            </Suspense>
          }
        />
        <Route path="/budgets" element={<BudgetsPage />} />
        <Route path="/categories" element={<CategoriesPage />} />
        <Route path="/portability" element={<PortabilityPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <PrivacyProvider>
          <AuthProvider>
            <BrowserRouter>
              <AppRoutes />
              <ThemedToaster />
              <PwaUpdateToast />
            </BrowserRouter>
          </AuthProvider>
        </PrivacyProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

export default App;
