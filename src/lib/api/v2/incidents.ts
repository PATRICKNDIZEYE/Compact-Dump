// Incidents and maintenance (Operator API v2).
import { useV2, v2Send } from '../v2';

export type IncidentStatus = 'investigating' | 'identified' | 'monitoring' | 'resolved';
export type IncidentSeverity = 'incident' | 'advisory';
export type IncidentUpdate = { at: string; status: IncidentStatus; message: string; by: string };
export type Incident = { id: string; title: string; status: IncidentStatus; severity: IncidentSeverity; components: string[]; startedAt: string; updatedAt: string; resolvedAt: string | null; updates: IncidentUpdate[] };
export type MaintenanceStatus = 'scheduled' | 'in_progress' | 'completed';
export type Maintenance = { id: string; title: string; components: string[]; startsAt: string; endsAt: string; status: MaintenanceStatus; note: string };
export type IncidentsResponse = { incidents: Incident[]; maintenance: Maintenance[] };

export const COMPONENTS = ['Mail engine', 'Gateway', 'Outbound queue', 'Web app', 'Sign-in', 'DNS checks'] as const;
export const INCIDENT_STATUS_LABEL: Record<IncidentStatus, string> = { investigating: 'Investigating', identified: 'Identified', monitoring: 'Monitoring', resolved: 'Resolved' };
export const SEVERITY_LABEL: Record<IncidentSeverity, string> = { incident: 'Incident', advisory: 'Advisory' };
export const MAINT_STATUS_LABEL: Record<MaintenanceStatus, string> = { scheduled: 'Scheduled', in_progress: 'In progress', completed: 'Completed' };

export const isActive = (i: Incident) => i.status !== 'resolved';
/** History = resolved within the last 30 days. */
export const isRecent = (i: Incident, now = Date.now()) => i.status === 'resolved' && now - Date.parse(i.resolvedAt ?? i.updatedAt) < 30 * 86_400_000;

export const useIncidents = () => useV2<IncidentsResponse>(['incidents'], '/incidents', undefined, { refetchMs: 30_000 });
export const createIncident = (v: { title: string; severity: IncidentSeverity; components: string[]; message: string }) => v2Send<Incident>('POST', '/incidents', v);
export const postIncidentUpdate = (id: string, v: { status: IncidentStatus; message: string }) => v2Send<Incident>('POST', `/incidents/${encodeURIComponent(id)}/updates`, v);
export const scheduleMaintenance = (v: { title: string; components: string[]; startsAt: string; endsAt: string; note: string }) => v2Send<Maintenance>('POST', '/maintenance', v);
