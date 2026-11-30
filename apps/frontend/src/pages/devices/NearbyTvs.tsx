import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItem,
  ListItemText,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import type { Device, LanInstall, LanInstallState, LanTv } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useCommandMutations } from '../../hooks/commandQueries';
import { useDeviceLan, usePendingDeviceMutations, useRoomList } from '../../hooks/fleetQueries';
import { formatRelative } from '../../utils/format';

const STATE: Record<LanInstallState, { label: string; color: 'default' | 'info' | 'warning' | 'success' | 'error' }> = {
  connecting: { label: 'Connecting', color: 'info' },
  waiting_allow: { label: 'Press OK on that TV', color: 'warning' },
  installing: { label: 'Installing', color: 'info' },
  finishing: { label: 'Finishing', color: 'info' },
  done: { label: 'Done', color: 'success' },
  failed: { label: 'Failed', color: 'error' },
};

/** What the TV found at an address, in a few words. */
export function describeLanTv(tv: LanTv): string {
  if (tv.device) return `${tv.device.name}${tv.device.roomNumber ? `, room ${tv.device.roomNumber}` : ''} · launcher ${tv.device.launcherVersion || 'unknown'}`;
  if (tv.pending) return `${tv.pending.model || 'TV'} waiting to be added (code ${tv.pending.pairingCode})`;
  return 'No Hotel Launcher yet';
}

/** The button for a TV found on the network: install, add (it already has Hotel Launcher) or update. */
export function lanTvAction(tv: LanTv): 'Install' | 'Add' | 'Update' {
  if (tv.device) return 'Update';
  return tv.pending ? 'Add' : 'Install';
}

interface Props {
  /** The TV that looks on its network and does the installing. */
  device: Device;
  /** Add new TVs to this room without asking; undefined asks for a room each time. */
  roomId?: string | null;
  /** Leave out TVs that are already added, as when adding a TV. */
  onlyNew?: boolean;
  /** Look for TVs as soon as this is shown. */
  autoScan?: boolean;
  onAdded?: (text: string) => void;
}

/**
 * Sets up the other TVs on this TV's network: this TV finds those with network debugging on and
 * installs Hotel Launcher on the one picked, so a new TV needs only network debugging and an OK press.
 */
export function NearbyTvs({ device, roomId: fixedRoom, onlyNew = false, autoScan = false, onAdded }: Props) {
  const { can } = useAuth();
  const canSend = can('devices.command');
  const lan = useDeviceLan(device.id);
  const { send } = useCommandMutations();
  const { claim } = usePendingDeviceMutations();
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [picking, setPicking] = useState<LanTv | null>(null);
  /** Rooms chosen for TVs being set up, by address; they are added there once they show up. */
  const wanted = useRef(new Map<string, string | null>());
  const offline = device.status === 'offline';

  const command = async (body: Parameters<typeof send.mutateAsync>[0], done: string) => {
    setResult(null);
    try {
      await send.mutateAsync(body);
      setResult({ ok: true, text: done });
    } catch (err) {
      setResult({ ok: false, text: errorMessage(err) });
    }
  };
  const scan = () => command({ type: 'lan_scan', target: { deviceIds: [device.id] } }, 'Looking for TVs. The list updates in a few seconds.');
  const added = (tv: LanTv, roomId: string | null) => {
    const text = `The TV at ${tv.ip} was added${roomId ? ' to its room' : ''}.`;
    setResult({ ok: true, text });
    onAdded?.(text);
  };
  const addWaiting = (tv: LanTv, roomId: string | null) => {
    setPicking(null);
    if (!tv.pending || !device.hotelId) return;
    setResult(null);
    claim.mutate(
      { id: tv.pending.id, body: { hotelId: device.hotelId, roomId } },
      { onSuccess: () => added(tv, roomId), onError: (err) => setResult({ ok: false, text: errorMessage(err) }) },
    );
  };
  const install = (tv: LanTv, roomId: string | null) => {
    wanted.current.set(tv.ip, roomId);
    setPicking(null);
    void command(
      { type: 'lan_install', payload: { ip: tv.ip }, target: { deviceIds: [device.id] } },
      `Setting up ${tv.ip}. Go to that TV: when it asks "Allow USB debugging?", tick "Always allow" and press OK.`,
    );
  };

  // A newly set up TV announces itself; add it to the chosen room as soon as it does.
  const tvs = lan.data?.tvs ?? [];
  useEffect(() => {
    if (!device.hotelId) return;
    for (const tv of tvs) {
      if (!tv.pending || !wanted.current.has(tv.ip) || claim.isPending) continue;
      const roomId = wanted.current.get(tv.ip) ?? null;
      wanted.current.delete(tv.ip);
      claim.mutate(
        { id: tv.pending.id, body: { hotelId: device.hotelId, roomId } },
        {
          onSuccess: () => added(tv, roomId),
          onError: (err) => setResult({ ok: false, text: errorMessage(err) }),
        },
      );
    }
  }, [tvs, device.hotelId, claim]);

  // When adding a TV, look straight away instead of waiting for a click.
  const scanned = useRef(false);
  useEffect(() => {
    if (!autoScan || scanned.current || !canSend || offline) return;
    scanned.current = true;
    void scan();
  }, [autoScan, canSend, offline]);

  const press = (tv: LanTv) => {
    const action = lanTvAction(tv);
    if (action === 'Update') return install(tv, null);
    if (fixedRoom !== undefined) return action === 'Add' ? addWaiting(tv, fixedRoom) : install(tv, fixedRoom);
    setPicking(tv);
  };
  const shown = onlyNew ? tvs.filter((tv) => !tv.device) : tvs;

  const installs = new Map((lan.data?.installs ?? []).map((i) => [i.ip, i] as [string, LanInstall]));

  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">
        This TV can install Hotel Launcher on the other TVs of its network. On each new TV, turn on Developer options, then USB debugging and
        Network debugging. Then find it here and press Install. Someone at that TV presses OK when it asks.
      </Typography>
      {canSend && (
        <Box>
          <Button variant="contained" size="small" onClick={() => void scan()} disabled={send.isPending || offline}>Find TVs on this network</Button>
          {offline && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>This TV is offline. Pick a TV that is on.</Typography>}
        </Box>
      )}
      {result && <Alert severity={result.ok ? 'success' : 'error'} onClose={() => setResult(null)}>{result.text}</Alert>}
      <QueryState isLoading={lan.isLoading} error={lan.error} onRetry={() => void lan.refetch()}>
        {lan.data?.scannedAt ? (
          <>
            <Typography variant="caption" color="text.secondary">
              Looked {formatRelative(lan.data.scannedAt)} from {lan.data.ownIp}.{' '}
              {shown.length === 0 ? (onlyNew ? 'No new TV found. Check that USB debugging and Network debugging are on, then look again.' : 'No other TV has network debugging on.') : ''}
            </Typography>
            <List dense disablePadding>
              {shown.map((tv) => {
                const job = installs.get(tv.ip);
                const running = job && job.state !== 'done' && job.state !== 'failed';
                return (
                  <ListItem
                    key={tv.ip}
                    divider
                    disableGutters
                    secondaryAction={
                      canSend && (
                        <Button size="small" variant={tv.device ? 'outlined' : 'contained'} disabled={!!running || send.isPending || claim.isPending || offline} onClick={() => press(tv)}>
                          {lanTvAction(tv)}
                        </Button>
                      )
                    }
                    sx={{ pr: 12 }}
                  >
                    <ListItemText
                      primary={tv.ip}
                      secondary={
                        <>
                          {describeLanTv(tv)}
                          {job && (
                            <Box component="span" sx={{ display: 'block', mt: 0.5 }}>
                              <Chip size="small" variant="outlined" color={STATE[job.state].color} label={STATE[job.state].label} sx={{ mr: 1 }} />
                              {job.message}
                            </Box>
                          )}
                        </>
                      }
                    />
                  </ListItem>
                );
              })}
            </List>
          </>
        ) : (
          <Typography variant="body2" color="text.secondary">Not looked yet.</Typography>
        )}
      </QueryState>
      {picking && device.hotelId && (
        <RoomPicker
          hotelId={device.hotelId}
          tv={picking}
          onCancel={() => setPicking(null)}
          onPick={(roomId) => (picking.pending ? addWaiting(picking, roomId) : install(picking, roomId))}
        />
      )}
    </Stack>
  );
}

function RoomPicker({ hotelId, tv, onCancel, onPick }: { hotelId: string; tv: LanTv; onCancel: () => void; onPick: (roomId: string | null) => void }) {
  const rooms = useRoomList(hotelId, { page: 1, pageSize: 500, sort: 'number', order: 'asc' });
  const [roomId, setRoomId] = useState('');
  return (
    <Dialog open onClose={onCancel} fullWidth maxWidth="xs">
      <DialogTitle>{tv.pending ? `Add the TV at ${tv.ip}` : `Install Hotel Launcher on ${tv.ip}`}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ mb: 2 }}>
          {tv.pending
            ? 'This TV already has Hotel Launcher. Pick its room.'
            : 'The TV at ' + tv.ip + ' asks "Allow USB debugging?". Someone there ticks "Always allow" and presses OK, and presses OK once more at the end so it can update itself.'}
        </Typography>
        <TextField select fullWidth size="small" label="Room" value={roomId} onChange={(e) => setRoomId(e.target.value)} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
          <MenuItem value="">No room yet</MenuItem>
          {(rooms.data?.data ?? []).map((r) => <MenuItem key={r.id} value={r.id}>Room {r.number}</MenuItem>)}
        </TextField>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>Cancel</Button>
        <Button variant="contained" onClick={() => onPick(roomId || null)}>{tv.pending ? 'Add' : 'Install'}</Button>
      </DialogActions>
    </Dialog>
  );
}
