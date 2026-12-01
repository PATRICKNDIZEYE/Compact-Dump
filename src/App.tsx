import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@/lib/api/client';
import { AuthProvider, useAuth } from '@/lib/auth';
import { ThemeProvider } from '@/lib/theme';
import { ToastProvider } from '@/lib/toast';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AppShell } from '@/components/AppShell';
import { Spinner } from '@/components/Feedback';
import Login from '@/pages/Login';

const Overview = lazy(() => import('@/pages/Overview'));
const Signups = lazy(() => import('@/pages/Signups'));
const Workspaces = lazy(() => import('@/pages/Workspaces'));
const WorkspaceDetail = lazy(() => import('@/pages/WorkspaceDetail'));
const Health = lazy(() => import('@/pages/Health'));
const Settings = lazy(() => import('@/pages/Settings'));

const queryClient = new QueryClient({
  defaultOptions: { queries: {
    staleTime: 15_000, refetchOnWindowFocus: true,
    // 4xx are answers, not outages: only retry network/5xx once.
    retry: (n, e) => n < 1 && (!(e instanceof ApiError) || e.status === 0 || e.status >= 500),
  } },
});

function RequireAuth() {
  const { state } = useAuth(); const loc = useLocation();
  if (state.status === 'loading') return <div className="flex h-dvh items-center justify-center" role="status"><Spinner className="size-5" label="Loading" /></div>;
  if (state.status === 'anon') return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  return <AppShell />;
}

function Fallback() { return <div className="flex justify-center py-24" role="status"><Spinner className="size-5" label="Loading" /></div>; }

export function App() {
  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <TooltipProvider delayDuration={300}>
            <BrowserRouter>
              <AuthProvider>
                <Suspense fallback={<Fallback />}>
                  <Routes>
                    <Route path="/login" element={<Login />} />
                    <Route element={<RequireAuth />}>
                      <Route index element={<Overview />} />
                      <Route path="signups" element={<Signups />} />
                      <Route path="workspaces" element={<Workspaces />} />
                      <Route path="workspaces/:id" element={<WorkspaceDetail />} />
                      <Route path="health" element={<Health />} />
                      <Route path="settings" element={<Navigate to="/settings/signup" replace />} />
                      <Route path="settings/:tab" element={<Settings />} />
                      <Route path="*" element={<div className="py-24 text-center"><h1 className="text-xl font-semibold">Page not found</h1><p className="mt-1 text-sm text-muted-foreground">Use the navigation or press Ctrl/⌘ K.</p></div>} />
                    </Route>
                  </Routes>
                </Suspense>
              </AuthProvider>
            </BrowserRouter>
          </TooltipProvider>
        </ToastProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
