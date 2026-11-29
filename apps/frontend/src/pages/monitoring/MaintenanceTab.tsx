import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { MAINTENANCE_MAX_DAYS, type MaintenanceWindow } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useHotelOptions } from '../../hooks/fleetQueries';
import { useMaintenanceWindows, useMonitoringMutations } from '../../hooks/monitoringQueries';
import { formatDateTime } from '../../utils/format';

const DURATIONS = [
  { label: '1 hour', hours: 1 },
  { label: '4 hours', hours: 4 },
  { label: '1 day', hours: 24 },
  { label: '3 days', hours: 72 },
];

/** A Date as the value of a datetime-local input, in the browser's time zone. */
export function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function windowState(w: MaintenanceWindow, now = Date.now()): 'active' | 'upcoming' | 'ended' {
  if (w.active) return 'active';
  return Date.parse(w.startsAt) > now ? 'upcoming' : 'ended';
}

function ScheduleDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const hotels = useHotelOptions(open);
  const { createMaintenance } = useMonitoringMutations();
  const [hotelId, setHotelId] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    const now = new Date();
    now.setSeconds(0, 0);
    setHotelId('');
    setStart(toLocalInput(now));
    setEnd(toLocalInput(new Date(now.getTime() + 4 * 3_600_000)));
    setReason('');
    setError(null);
  }, [open]);
  const startMs = Date.parse(start);
  const endMs = Date.parse(end);
  const rangeError = !start || !end || Number.isNaN(startMs) || Number.isNaN(endMs)
    ? 'Enter a start and an end'
    : endMs <= startMs
      ? 'The end must be after the start'
      : endMs - startMs > MAINTENANCE_MAX_DAYS * 86_400_000
        ? `At most ${MAINTENANCE_MAX_DAYS} days`
        : null;

  const save = async () => {
    setError(null);
    try {
      await createMaintenance.mutateAsync({ hotelId, startsAt: new Date(startMs).toISOString(), endsAt: new Date(endMs).toISOString(), reason: reason.trim() });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Dialog open={open} onClose={createMaintenance.isPending ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Schedule maintenance</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {error && <Alert severity="error">{error}</Alert>}
          <Alert severity="info">No new alerts are raised for the hotel during the window, and so none are sent. Alerts that are already open stay open.</Alert>
          <TextField select label="Hotel" value={hotelId} onChange={(e) => setHotelId(e.target.value)} required>
            {(hotels.data?.data ?? []).map((h) => <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>)}
          </TextField>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField type="datetime-local" label="From" value={start} onChange={(e) => setStart(e.target.value)} fullWidth slotProps={{ inputLabel: { shrink: true } }} />
            <TextField type="datetime-local" label="Until" value={end} onChange={(e) => setEnd(e.target.value)} fullWidth error={!!rangeError && !!start} helperText={rangeError ?? 'Your local time'} slotProps={{ inputLabel: { shrink: true } }} />
          </Stack>
          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
            {DURATIONS.map((d) => (
              <Chip key={d.hours} size="small" label={d.label} onClick={() => !Number.isNaN(startMs) && setEnd(toLocalInput(new Date(startMs + d.hours * 3_600_000)))} />
            ))}
          </Stack>
          <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} slotProps={{ htmlInput: { maxLength: 300 } }} helperText="For example: network switch replacement" />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={createMaintenance.isPending}>Cancel</Button>
        <Button variant="contained" onClick={() => void save()} disabled={!hotelId || !!rangeError} loading={createMaintenance.isPending}>Schedule</Button>
      </DialogActions>
    </Dialog>
  );
}

export function MaintenanceTab() {
  const { can } = useAuth();
  const manage = can('monitoring.manage');
  const windows = useMaintenanceWindows();
  const { endMaintenance } = useMonitoringMutations();
  const [creating, setCreating] = useState(false);
  const [ending, setEnding] = useState<MaintenanceWindow | null>(null);
  const endingState = ending ? windowState(ending) : null;

  return (
    <Card>
      <CardHeader
        title="Maintenance windows"
        subheader="Planned work at a hotel, such as network or power work, when TVs going offline is expected."
        action={manage && <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>Schedule maintenance</Button>}
      />
      <QueryState isLoading={windows.isLoading} error={windows.error} onRetry={() => void windows.refetch()}>
        {windows.data?.length === 0 ? (
          <CardContent sx={{ py: 5, textAlign: 'center', color: 'text.secondary' }}>No maintenance planned. Windows that ended in the last 7 days also show here.</CardContent>
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Hotel</TableCell>
                  <TableCell>From</TableCell>
                  <TableCell>Until</TableCell>
                  <TableCell>Reason</TableCell>
                  <TableCell>Status</TableCell>
                  {manage && <TableCell align="right">Actions</TableCell>}
                </TableRow>
              </TableHead>
              <TableBody>
                {windows.data?.map((w) => {
                  const state = windowState(w);
                  return (
                    <TableRow key={w.id}>
                      <TableCell sx={{ fontWeight: 600 }}>{w.hotelName}</TableCell>
                      <TableCell>{formatDateTime(w.startsAt)}</TableCell>
                      <TableCell>{formatDateTime(w.endsAt)}</TableCell>
                      <TableCell>{w.reason || '—'}{w.createdBy && <><br /><small>by {w.createdBy}</small></>}</TableCell>
                      <TableCell>
                        <Chip size="small" variant="outlined" color={state === 'active' ? 'warning' : 'default'} label={state === 'active' ? 'In progress' : state === 'upcoming' ? 'Planned' : 'Ended'} />
                      </TableCell>
                      {manage && (
                        <TableCell align="right">
                          {state !== 'ended' && <Button size="small" color={state === 'active' ? 'primary' : 'error'} onClick={() => setEnding(w)}>{state === 'active' ? 'End now' : 'Delete'}</Button>}
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </QueryState>
      <ScheduleDialog open={creating} onClose={() => setCreating(false)} />
      <ConfirmDialog
        open={ending !== null}
        title={endingState === 'active' ? `End maintenance at ${ending?.hotelName}?` : `Delete planned maintenance at ${ending?.hotelName}?`}
        message={endingState === 'active' ? 'Alerts are raised again straight away, including for TVs that are offline now.' : 'The window is removed.'}
        confirmLabel={endingState === 'active' ? 'End now' : 'Delete'}
        destructive={endingState !== 'active'}
        onConfirm={() => endMaintenance.mutateAsync(ending!.id)}
        onClose={() => setEnding(null)}
      />
    </Card>
  );
}
