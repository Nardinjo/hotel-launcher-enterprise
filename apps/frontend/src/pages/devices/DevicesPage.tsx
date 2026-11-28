import { useSearchParams } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { useFleetRealtime } from '../../hooks/useFleetRealtime';
import { DeviceTable } from './DeviceTable';

const STATUSES = ['online', 'warning', 'offline', 'unassigned'] as const;

export function DevicesPage() {
  useFleetRealtime();
  const [params] = useSearchParams();
  const s = params.get('status');
  const initial = (STATUSES as readonly string[]).includes(s ?? '') ? (s as (typeof STATUSES)[number]) : '';
  return (
    <>
      <PageHeader title="TV fleet" subtitle="Every enrolled TV, its live status and health. Updates in real time." />
      <DeviceTable key={initial} initialStatus={initial} />
    </>
  );
}
