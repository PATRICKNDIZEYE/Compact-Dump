import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router';
import { config } from '@/lib/config';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from '@/lib/api/client';
import { AuthProvider, useAuth } from '@/lib/auth';
import { ThemeProvider } from '@/lib/theme';
import { ToastProvider } from '@/lib/toast';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AppShell } from '@/components/AppShell';
import { Spinner } from '@/components/Feedback';
import Login from '@/pages/Login';

const page = (f: () => Promise<{ default: React.ComponentType }>) => lazy(f);
const Home = page(() => import('@/pages/home/Home'));
const Organizations = page(() => import('@/pages/customers/Organizations'));
const OrganizationDetail = page(() => import('@/pages/customers/OrganizationDetail'));
const People = page(() => import('@/pages/customers/People'));
const Domains = page(() => import('@/pages/customers/Domains'));
const Onboarding = page(() => import('@/pages/customers/Onboarding'));
const Requests = page(() => import('@/pages/support/Requests'));
const Conversations = page(() => import('@/pages/support/Conversations'));
const Queue = page(() => import('@/pages/mail/Queue'));
const Deliverability = page(() => import('@/pages/mail/Deliverability'));
const Suppressions = page(() => import('@/pages/mail/Suppressions'));
const Abuse = page(() => import('@/pages/safety/Abuse'));
const Blocks = page(() => import('@/pages/safety/Blocks'));
const Limits = page(() => import('@/pages/safety/Limits'));
const Health = page(() => import('@/pages/platform/Health'));
const Incidents = page(() => import('@/pages/platform/Incidents'));
const Jobs = page(() => import('@/pages/platform/Jobs'));
const Engine = page(() => import('@/pages/platform/Engine'));
const Backups = page(() => import('@/pages/platform/Backups'));
const Staff = page(() => import('@/pages/staff/Staff'));
const Roles = page(() => import('@/pages/staff/Roles'));
const Audit = page(() => import('@/pages/staff/Audit'));
const SignupPolicy = page(() => import('@/pages/settings/SignupPolicy'));
const Invites = page(() => import('@/pages/settings/Invites'));
const Revenue = page(() => import('@/pages/revenue/Revenue'));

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

function NotFound() { return <div className="py-24 text-center"><h1 className="text-xl font-semibold">Page not found</h1><p className="mt-1 text-sm text-muted-foreground">Use the navigation or press Ctrl/⌘ K.</p></div>; }
function LegacyOrg() { const { id = '' } = useParams(); return <Navigate to={`/organizations/${id}`} replace />; }
function LegacyKeepSearch({ to }: { to: string }) { const loc = useLocation(); return <Navigate to={to + loc.search} replace />; }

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
                      <Route index element={<Home />} />
                      <Route path="organizations" element={<Organizations />} />
                      <Route path="organizations/:id/:tab?" element={<OrganizationDetail />} />
                      <Route path="people" element={<People />} />
                      <Route path="domains" element={<Domains />} />
                      <Route path="onboarding" element={<Onboarding />} />
                      <Route path="support/requests" element={<Requests />} />
                      <Route path="support/conversations" element={<Conversations />} />
                      <Route path="mail/queue" element={<Queue />} />
                      <Route path="mail/deliverability" element={<Deliverability />} />
                      <Route path="mail/suppressions" element={<Suppressions />} />
                      <Route path="safety/abuse" element={<Abuse />} />
                      <Route path="safety/blocks" element={<Blocks />} />
                      <Route path="safety/limits" element={<Limits />} />
                      <Route path="platform/health" element={<Health />} />
                      <Route path="platform/incidents" element={<Incidents />} />
                      <Route path="platform/jobs" element={<Jobs />} />
                      <Route path="platform/engine" element={<Engine />} />
                      <Route path="platform/backups" element={<Backups />} />
                      <Route path="revenue/:what" element={config.billing ? <Revenue /> : <NotFound />} />
                      <Route path="staff" element={<Staff />} />
                      <Route path="staff/roles" element={<Roles />} />
                      <Route path="staff/audit" element={<Audit />} />
                      <Route path="settings" element={<Navigate to="/settings/signup" replace />} />
                      <Route path="settings/signup" element={<SignupPolicy />} />
                      <Route path="settings/invites" element={<Invites />} />
                      {/* Old addresses keep working for bookmarks and links in old audit trails. */}
                      <Route path="workspaces" element={<Navigate to="/organizations" replace />} />
                      <Route path="workspaces/:id" element={<LegacyOrg />} />
                      <Route path="signups" element={<LegacyKeepSearch to="/onboarding" />} />
                      <Route path="health" element={<Navigate to="/platform/health" replace />} />
                      <Route path="settings/audit" element={<Navigate to="/staff/audit" replace />} />
                      <Route path="settings/blocklist" element={<Navigate to="/safety/blocks" replace />} />
                      <Route path="settings/operators" element={<Navigate to="/staff" replace />} />
                      <Route path="*" element={<NotFound />} />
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
