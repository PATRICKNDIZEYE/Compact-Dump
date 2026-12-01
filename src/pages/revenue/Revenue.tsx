import { useLocation } from 'react-router';
import { PageHeader } from '@/components/PageHeader';
import { Unavailable } from '@/components/V2State';

export default function Revenue() {
  const name = useLocation().pathname.split('/').pop() ?? 'revenue';
  return <><PageHeader title={name.charAt(0).toUpperCase() + name.slice(1)} description="Billing." /><Unavailable what="Billing" /></>;
}
