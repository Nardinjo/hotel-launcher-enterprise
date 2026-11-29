import { useSearchParams } from 'react-router-dom';
import { PageHeader } from '../../components/PageHeader';
import { useFleetRealtime } from '../../hooks/useFleetRealtime';
import { useAuth } from '../../context/AuthContext';
import { DeviceTable } from './DeviceTable';
import { PendingDevicesPanel } from './PendingDevicesPanel';

const STATUSES = ['online', 'warning', 'offline', 'unassigned'] as const;

export function DevicesPage() {
  useFleetRealtime();
  const { can } = useAuth();
  const [params] = useSearchParams();
  const s = params.get('status');
  const initial = (STATUSES as readonly string[]).includes(s ?? '') ? (s as (typeof STATUSES)[number]) : '';
  return (
    <>
      <PageHeader title="TV fleet" subtitle="Every enrolled TV, its live status and health. Updates in real time." />
      {can('devices.update') && <PendingDevicesPanel />}
      <DeviceTable key={initial} initialStatus={initial} />
    </>
  );
}
