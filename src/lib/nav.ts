import { Activity, Boxes, Building2, ClipboardList, DatabaseBackup, Flag, Gauge, Globe, House, KeyRound, LifeBuoy, MailMinus, MessagesSquare, Receipt, ReceiptText, ScrollText, Send, ShieldBan, ShieldCheck, Siren, SlidersHorizontal, Ticket, Timer, UserCog, Users, Wallet, type LucideIcon } from 'lucide-react';
import { config } from '@/lib/config';

export type NavBadge = 'onboarding' | 'abuse' | 'requests';
export type NavItem = { to: string; label: string; icon: LucideIcon; end?: boolean; badge?: NavBadge; dot?: 'health'; words?: string };
export type NavSection = { id: string; label: string | null; items: NavItem[]; /** Hidden until the backend exists (feature flag). */ flag?: 'billing' };

/** The approved information architecture (ADMIN_IA_STUDY section 3.2). */
export const NAV_SECTIONS: NavSection[] = [
  { id: 'home', label: null, items: [{ to: '/', label: 'Home', icon: House, end: true, words: 'overview dashboard needs attention' }] },
  { id: 'customers', label: 'Customers', items: [
    { to: '/organizations', label: 'Organizations', icon: Building2, words: 'workspaces companies customers' },
    { to: '/people', label: 'People', icon: Users, words: 'mailboxes users' },
    { to: '/domains', label: 'Domains', icon: Globe, words: 'dns records claim' },
    { to: '/onboarding', label: 'Onboarding', icon: ClipboardList, badge: 'onboarding', words: 'signups funnel stuck waitlist pipeline' },
  ] },
  { id: 'support', label: 'Support', items: [
    { to: '/support/requests', label: 'Requests', icon: LifeBuoy, badge: 'requests', words: 'tickets help' },
    { to: '/support/conversations', label: 'Conversations', icon: MessagesSquare, words: 'assistant chat handoff' },
  ] },
  { id: 'mail', label: 'Mail operations', items: [
    { to: '/mail/queue', label: 'Delivery & queue', icon: Send, words: 'outbound deferred' },
    { to: '/mail/deliverability', label: 'Deliverability', icon: ShieldCheck, words: 'bounces complaints spf dkim dmarc reputation' },
    { to: '/mail/suppressions', label: 'Suppressions', icon: MailMinus, words: 'bounce complaint unsubscribe' },
  ] },
  { id: 'safety', label: 'Trust & safety', items: [
    { to: '/safety/abuse', label: 'Abuse reports', icon: Flag, badge: 'abuse', words: 'spam phishing' },
    { to: '/safety/blocks', label: 'Blocks & suspensions', icon: ShieldBan, words: 'blocklist suspended' },
    { to: '/safety/limits', label: 'Sending limits', icon: Gauge, words: 'rate quota' },
  ] },
  { id: 'platform', label: 'Platform', items: [
    { to: '/platform/health', label: 'Service health', icon: Activity, dot: 'health', words: 'status uptime errors' },
    { to: '/platform/incidents', label: 'Incidents & maintenance', icon: Siren, words: 'outage status page' },
    { to: '/platform/jobs', label: 'Background jobs', icon: Timer, words: 'scheduler' },
    { to: '/platform/engine', label: 'Engine & versions', icon: Boxes, words: 'mail engine contract suite gateway build' },
    { to: '/platform/backups', label: 'Backups', icon: DatabaseBackup, words: 'restore' },
  ] },
  { id: 'revenue', label: 'Revenue', flag: 'billing', items: [
    { to: '/revenue/plans', label: 'Plans', icon: Wallet },
    { to: '/revenue/subscriptions', label: 'Subscriptions', icon: Receipt },
    { to: '/revenue/invoices', label: 'Invoices', icon: ReceiptText },
  ] },
  { id: 'staff', label: 'Staff & access', items: [
    { to: '/staff', label: 'Staff', icon: UserCog, end: true, words: 'operators team approvals' },
    { to: '/staff/roles', label: 'Roles & permissions', icon: KeyRound },
    { to: '/staff/audit', label: 'Audit log', icon: ScrollText, words: 'history actions' },
  ] },
  { id: 'settings', label: 'Settings', items: [
    { to: '/settings/signup', label: 'Signup policy', icon: SlidersHorizontal, words: 'mode open invite closed' },
    { to: '/settings/invites', label: 'Invite codes', icon: Ticket },
  ] },
];

export const visibleSections = (billing = config.billing) => NAV_SECTIONS.filter((s) => s.flag !== 'billing' || billing);
export const allNavItems = () => visibleSections().flatMap((s) => s.items);
export const isItemActive = (item: NavItem, pathname: string) => (item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(item.to + '/'));
export const sectionOf = (pathname: string) => visibleSections().find((s) => s.items.some((i) => isItemActive(i, pathname)))?.id ?? null;
