// Runtime config. In the container, Caddy serves /config.json from env at start, so one image serves every environment.
// In dev it falls back to Vite env.
export type Environment = 'production' | 'staging' | 'development';
export type AppConfig = { environment: Environment; apiBase: string; /** Revenue section (plans, subscriptions, invoices). Hidden until billing exists. */ billing: boolean };

const ENVS: Environment[] = ['production', 'staging', 'development'];
export function normaliseEnvironment(v: unknown): Environment {
  const s = String(v ?? '').toLowerCase();
  if (s === 'prod') return 'production';
  if (s === 'dev' || s === 'local') return 'development';
  return (ENVS as string[]).includes(s) ? (s as Environment) : 'production'; // unknown values fail safe, toward the most careful label
}

export const config: AppConfig = {
  environment: normaliseEnvironment(import.meta.env.VITE_ENVIRONMENT ?? 'development'),
  apiBase: String(import.meta.env.VITE_OPERATOR_API_URL ?? '/operator-api').replace(/\/+$/, ''),
  billing: String(import.meta.env.VITE_BILLING ?? 'false') === 'true',
};

export async function loadRuntimeConfig(): Promise<void> {
  try {
    const r = await fetch('/config.json', { headers: { Accept: 'application/json' }, cache: 'no-store' });
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return;
    const j = (await r.json()) as Partial<{ environment: string; api_base: string; billing: boolean }>;
    if (j.environment) config.environment = normaliseEnvironment(j.environment);
    if (typeof j.billing === 'boolean') config.billing = j.billing;
    if (j.api_base) config.apiBase = j.api_base.replace(/\/+$/, '');
  } catch { /* no runtime config: keep build-time values */ }
}
