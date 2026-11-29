import { useState } from 'react';
import {
  Box,
  Button,
  Card,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import type { Alert as FleetAlert } from '@hle/shared';
import type { AlertListParams } from '../../api/fleet';
import { errorMessage } from '../../api/client';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { SeverityChip } from '../../components/fleet/SeverityChip';
import { useAuth } from '../../context/AuthContext';
import { useAlertList, useAlertMutations, useHotelOptions } from '../../hooks/fleetQueries';
import { useFleetRealtime } from '../../hooks/useFleetRealtime';
import { alertTypeLabel } from '../../utils/alerts';
import { formatDateTime, formatRelative } from '../../utils/format';
import { DeviceDetailDrawer } from '../devices/DeviceDetailDrawer';

const STATUS_LABEL: Record<FleetAlert['status'], string> = { open: 'Open', acknowledged: 'Acknowledged', resolved: 'Resolved' };

export function AlertsPage() {
  useFleetRealtime();
  const { can } = useAuth();
  const [status, setStatus] = useState<NonNullable<AlertListParams['status']>>('active');
  const [severity, setSeverity] = useState<'' | FleetAlert['severity']>('');
  const [hotelId, setHotelId] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [device, setDevice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const hotels = useHotelOptions();
  const list = useAlertList({ page: page + 1, pageSize, status, severity: severity || undefined, hotelId: hotelId || undefined });
  const { acknowledge, resolve } = useAlertMutations();
  const manage = can('monitoring.manage');

  const run = async (fn: () => Promise<unknown>) => {
    setActionError(null);
    try { await fn(); } catch (err) { setActionError(errorMessage(err)); }
  };

  return (
    <>
      <PageHeader title="Alerts" subtitle="Raised automatically by the rules under Monitoring: offline TVs, hotel outages, high temperature, low storage and memory." />
      <Card>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ p: 2 }}>
          <TextField select label="Status" value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPage(0); }} sx={{ minWidth: 180 }}>
            <MenuItem value="active">Open and acknowledged</MenuItem>
            <MenuItem value="open">Open</MenuItem>
            <MenuItem value="acknowledged">Acknowledged</MenuItem>
            <MenuItem value="resolved">Resolved</MenuItem>
          </TextField>
          <TextField select label="Severity" value={severity} onChange={(e) => { setSeverity(e.target.value as typeof severity); setPage(0); }} sx={{ minWidth: 160 }}>
            <MenuItem value="">All</MenuItem>
            <MenuItem value="critical">Critical</MenuItem>
            <MenuItem value="warning">Warning</MenuItem>
            <MenuItem value="info">Info</MenuItem>
          </TextField>
          <TextField select label="Hotel" value={hotelId} onChange={(e) => { setHotelId(e.target.value); setPage(0); }} sx={{ minWidth: 200 }}>
            <MenuItem value="">All hotels</MenuItem>
            {hotels.data?.data.map((h) => <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>)}
          </TextField>
        </Stack>
        {actionError && <Box sx={{ px: 2, pb: 1, color: 'error.main' }}><Typography variant="body2">{actionError}</Typography></Box>}
        <QueryState isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Severity</TableCell>
                  <TableCell>Alert</TableCell>
                  <TableCell>Hotel</TableCell>
                  <TableCell>Raised</TableCell>
                  <TableCell>Status</TableCell>
                  {manage && <TableCell align="right">Actions</TableCell>}
                </TableRow>
              </TableHead>
              <TableBody>
                {list.data?.data.map((a) => (
                  <TableRow key={a.id} hover>
                    <TableCell><SeverityChip severity={a.severity} /></TableCell>
                    <TableCell>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{alertTypeLabel(a.type)}</Typography>
                      <Typography variant="body2">{a.message}</Typography>
                      {a.deviceId && (
                        <Button size="small" sx={{ p: 0, minWidth: 0, textTransform: 'none' }} onClick={() => setDevice(a.deviceId)}>
                          {a.deviceName ?? 'View TV'}
                        </Button>
                      )}
                    </TableCell>
                    <TableCell>{a.hotelName ?? '—'}</TableCell>
                    <TableCell title={formatDateTime(a.raisedAt)}>{formatRelative(a.raisedAt)}</TableCell>
                    <TableCell>
                      {STATUS_LABEL[a.status]}
                      {a.resolvedAt && <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{formatRelative(a.resolvedAt)}</Typography>}
                    </TableCell>
                    {manage && (
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        {a.status === 'open' && <Button size="small" onClick={() => run(() => acknowledge.mutateAsync(a.id))}>Acknowledge</Button>}
                        {a.status !== 'resolved' && <Button size="small" onClick={() => run(() => resolve.mutateAsync(a.id))}>Resolve</Button>}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
                {list.data?.data.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={manage ? 6 : 5}>
                      <Box sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
                        {status === 'resolved' ? 'No resolved alerts.' : 'No active alerts. The fleet is healthy.'}
                      </Box>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination component="div" count={list.data?.meta.total ?? 0} page={page} rowsPerPage={pageSize} rowsPerPageOptions={[10, 25, 50, 100]} onPageChange={(_e, p) => setPage(p)} onRowsPerPageChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); }} />
        </QueryState>
      </Card>
      <DeviceDetailDrawer deviceId={device} onClose={() => setDevice(null)} />
    </>
  );
}
