import { useEffect, useState } from 'react';
import {
  Box, Button, Card, Chip, IconButton, MenuItem, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditOutlined from '@mui/icons-material/EditOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import type { MediaSchedule } from '@hle/shared';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useHotelOptions } from '../../hooks/fleetQueries';
import { useMediaSchedules, usePlaylists, useMediaMutations } from '../../hooks/mediaQueries';
import { PLACEMENT_LABELS, STATE_LABELS, scheduleState, windowText, type ScheduleState } from '../../utils/media';
import { ScheduleDialog } from './ScheduleDialog';

const STATE_COLORS: Record<ScheduleState, 'success' | 'default' | 'warning' | 'info'> = {
  on: 'success', overridden: 'warning', waiting: 'default', upcoming: 'info', ended: 'default', disabled: 'default',
};

/** Re-renders every minute so "On now" follows the clock. */
function useMinuteTick() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

export function SchedulesTab() {
  const { can } = useAuth();
  const manage = can('media.manage');
  const [hotelId, setHotelId] = useState('');
  const hotels = useHotelOptions();
  const schedules = useMediaSchedules(hotelId || undefined);
  const playlists = usePlaylists();
  const { removeSchedule } = useMediaMutations();
  const [editing, setEditing] = useState<MediaSchedule | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<MediaSchedule | null>(null);
  const now = useMinuteTick();
  const rows = schedules.data ?? [];

  return (
    <>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 2, alignItems: { sm: 'center' } }}>
        <TextField select label="Hotel" value={hotelId} onChange={(e) => setHotelId(e.target.value)} sx={{ minWidth: 240 }} size="small" slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
          <MenuItem value="">All hotels</MenuItem>
          {(hotels.data?.data ?? []).map((h) => <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>)}
        </TextField>
        <Box sx={{ flex: 1 }} />
        {manage && <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)} disabled={!playlists.data?.length}>New schedule</Button>}
      </Stack>
      <QueryState isLoading={schedules.isLoading} error={schedules.error} onRetry={() => void schedules.refetch()}>
        {rows.length === 0 ? (
          <Card><Box sx={{ py: 8, px: 2, textAlign: 'center', color: 'text.secondary' }}>
            No schedules{hotelId ? ' for this hotel' : ''}. A schedule plays a playlist on a hotel's TVs as signage or as a screensaver, on the days and hours you choose.
          </Box></Card>
        ) : (
          <Card>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Schedule</TableCell>
                    <TableCell>Playlist</TableCell>
                    <TableCell>TVs</TableCell>
                    <TableCell>When (hotel time)</TableCell>
                    <TableCell align="right">Priority</TableCell>
                    <TableCell>Now</TableCell>
                    {manage && <TableCell align="right">Actions</TableCell>}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {rows.map((s) => {
                    const st = scheduleState(s, rows, now);
                    return (
                      <TableRow key={s.id} hover>
                        <TableCell>
                          <Typography variant="body2" sx={{ fontWeight: 500 }}>{s.name}</Typography>
                          <Typography variant="caption" color="text.secondary">{PLACEMENT_LABELS[s.placement]}{s.placement === 'screensaver' ? ` after ${s.idleMinutes} min idle` : ''} · {s.hotelName}</Typography>
                        </TableCell>
                        <TableCell>{s.playlistName}</TableCell>
                        <TableCell>
                          <Typography variant="body2">{s.deviceCount} {s.deviceCount === 1 ? 'TV' : 'TVs'}</Typography>
                          {s.tags.length > 0 && <Stack direction="row" spacing={0.5} sx={{ mt: 0.5, flexWrap: 'wrap', gap: 0.5 }}>{s.tags.map((t) => <Chip key={t} size="small" label={t} variant="outlined" />)}</Stack>}
                        </TableCell>
                        <TableCell sx={{ minWidth: 180 }}>{windowText(s)}</TableCell>
                        <TableCell align="right">{s.priority}</TableCell>
                        <TableCell>
                          <Tooltip title={st.by ? `${st.by.name} plays instead (priority ${st.by.priority})` : ''}>
                            <Chip size="small" color={STATE_COLORS[st.state]} label={STATE_LABELS[st.state]} variant={st.state === 'on' ? 'filled' : 'outlined'} />
                          </Tooltip>
                        </TableCell>
                        {manage && (
                          <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                            <Tooltip title="Edit"><IconButton size="small" aria-label={`Edit ${s.name}`} onClick={() => setEditing(s)}><EditOutlined fontSize="small" /></IconButton></Tooltip>
                            <Tooltip title="Delete"><IconButton size="small" aria-label={`Delete ${s.name}`} onClick={() => setDeleting(s)}><DeleteOutline fontSize="small" /></IconButton></Tooltip>
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>
        )}
      </QueryState>
      <ScheduleDialog open={creating || !!editing} schedule={editing} playlists={playlists.data ?? []} hotelId={hotelId} onClose={() => { setCreating(false); setEditing(null); }} />
      <ConfirmDialog
        open={!!deleting}
        title={`Delete ${deleting?.name ?? ''}?`}
        message="TVs stop playing it within a minute. The playlist stays."
        confirmLabel="Delete"
        destructive
        onConfirm={() => removeSchedule.mutateAsync(deleting!.id)}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}
