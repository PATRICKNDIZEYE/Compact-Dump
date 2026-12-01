import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api/endpoints';
import { v2Get } from '@/lib/api/v2';
import { isStuck } from '@/lib/onboarding';
import { pollWhileActive } from '@/lib/activity';
import type { NavBadge } from '@/lib/nav';

/** Counts for sidebar badges. Only work queues get one. A badge is absent (not zero) when the server cannot answer. */
export function useNavBadges(): Partial<Record<NavBadge, number>> {
  const onboarding = useQuery({
    queryKey: ['nav-badge', 'onboarding'], staleTime: 60_000, refetchInterval: pollWhileActive(120_000),
    queryFn: async () => {
      const [run, wait] = await Promise.all([api.signups.list({ status: 'in_progress', limit: 500 }), api.signups.list({ status: 'waitlist', limit: 1 })]);
      return run.signups.filter((s) => isStuck(s)).length + wait.total;
    },
  });
  const count = (key: string, path: string) => ({ queryKey: ['nav-badge', key], staleTime: 60_000, refetchInterval: pollWhileActive(120_000), queryFn: async () => { const r = await v2Get<{ total: number }>(path, { status: 'open', limit: 1 }); return r.available ? r.data.total : null; } });
  const abuse = useQuery(count('abuse', '/abuse-reports'));
  const requests = useQuery(count('requests', '/support/requests'));
  const out: Partial<Record<NavBadge, number>> = {};
  if (onboarding.data) out.onboarding = onboarding.data;
  if (abuse.data) out.abuse = abuse.data;
  if (requests.data) out.requests = requests.data;
  return out;
}
