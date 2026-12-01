// Incidents and maintenance (Operator API: /incidents), typed from docs/operator-api.yaml.
import { useV2, v2Send } from '../v2';
import type { Schemas, Strict } from '../types';

export type Incident = Omit<Strict<Schemas['Incident']>, 'latestUpdate'> & { latestUpdate: { id: number; at: string; status: string; message: string; public: boolean; author: string } | null };
export type Impact = Schemas['Impact'];
export type ComponentId = Schemas['Component'];
export type IncidentsResponse = { incidents: Incident[]; components: { id: ComponentId; label: string }[]; statuses: { incident?: string[]; maintenance?: string[] } & Record<string, unknown>; impacts: string[] };
export type IncidentKind = 'incident' | 'maintenance';

export const INCIDENT_STATUSES = ['investigating', 'identified', 'monitoring', 'resolved'] as const;
export const MAINTENANCE_STATUSES = ['scheduled', 'in_progress', 'completed', 'cancelled'] as const;
export const STATUS_LABEL: Record<string, string> = { investigating: 'Investigating', identified: 'Identified', monitoring: 'Monitoring', resolved: 'Resolved', scheduled: 'Scheduled', in_progress: 'In progress', completed: 'Completed', cancelled: 'Cancelled' };
export const IMPACT_LABEL: Record<Impact, string> = { none: 'No impact', minor: 'Minor', major: 'Major', critical: 'Critical' };
export const statusesFor = (k: IncidentKind): readonly string[] => (k === 'incident' ? INCIDENT_STATUSES : MAINTENANCE_STATUSES);

export const useIncidents = (status: 'active' | 'closed' | 'all' = 'all') => useV2<IncidentsResponse>(['incidents', status], '/incidents', { status }, { refetchMs: 30_000 });
export const useIncident = (id: number | null) => useV2<{ incident: Incident }>(['incident', id], `/incidents/${id}`, undefined, { enabled: id !== null });
export const createIncident = (v: { kind: IncidentKind; title: string; message: string; impact?: Impact; components: ComponentId[]; status?: string; public?: boolean; scheduledStart?: string; scheduledEnd?: string }) => v2Send<{ incident: Incident }>('POST', '/incidents', v);
export const postIncidentUpdate = (id: number, v: { status: string; message: string; public?: boolean }) => v2Send<{ incident: Incident }>('POST', `/incidents/${id}/updates`, v);
export const patchIncident = (id: number, v: Partial<{ title: string; impact: Impact; public: boolean; publicTitle: string | null }>) => v2Send<{ incident: Incident }>('PATCH', `/incidents/${id}`, v);
