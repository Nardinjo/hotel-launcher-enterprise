import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert, Button } from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import type { PendingDevice } from '@hle/shared';
import { PageHeader } from '../../components/PageHeader';
import { useFleetRealtime } from '../../hooks/useFleetRealtime';
import { useAuth } from '../../context/AuthContext';
import { DeviceTable } from './DeviceTable';
import { FindTvDialog } from './FindTvDialog';
import { AddTvDialog, PendingDevicesPanel } from './PendingDevicesPanel';

const STATUSES = ['online', 'warning', 'offline', 'unassigned'] as const;

export function DevicesPage() {
  useFleetRealtime();
  const { can } = useAuth();
  const [params] = useSearchParams();
  const s = params.get('status');
  const initial = (STATUSES as readonly string[]).includes(s ?? '') ? (s as (typeof STATUSES)[number]) : '';
  const [finding, setFinding] = useState(false);
  const [adding, setAdding] = useState<PendingDevice | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <>
      <PageHeader
        title="TV fleet"
        subtitle="Every enrolled TV, its live status and health. Updates in real time."
        actions={can('devices.update') && <Button variant="contained" startIcon={<AddOutlined />} onClick={() => setFinding(true)}>Add TV</Button>}
      />
      {notice && <Alert severity="success" onClose={() => setNotice(null)} sx={{ mb: 2 }}>{notice}</Alert>}
      {finding && <FindTvDialog onClose={() => setFinding(false)} onChoose={(d) => { setFinding(false); setAdding(d); }} />}
      {adding && <AddTvDialog device={adding} onClose={() => setAdding(null)} onAdded={setNotice} />}
      {can('devices.update') && <PendingDevicesPanel />}
      <DeviceTable key={initial} initialStatus={initial} />
    </>
  );
}
