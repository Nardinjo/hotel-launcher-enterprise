import { useEffect, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import TvOutlined from '@mui/icons-material/TvOutlined';
import type { Hotel, PendingDevice, Room } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { useDebounce } from '../../hooks/useDebounce';
import { useHotelOptions, usePendingDeviceMutations, usePendingDevices, useRoomList } from '../../hooks/fleetQueries';
import { formatRelative } from '../../utils/format';

import { tvTitle as title } from './FindTvDialog';

/** Pick a hotel and (optionally) a room for a new TV. */
export function AddTvDialog({ device, onClose, onAdded }: { device: PendingDevice; onClose: () => void; onAdded: (message: string) => void }) {
  const { claim } = usePendingDeviceMutations();
  const hotels = useHotelOptions();
  const [hotel, setHotel] = useState<Hotel | null>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const [roomSearch, setRoomSearch] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const search = useDebounce(roomSearch);
  // With a single hotel there is nothing to choose.
  const onlyHotel = hotels.data?.data.length === 1 ? hotels.data.data[0]! : null;
  useEffect(() => {
    if (onlyHotel) setHotel((h) => h ?? onlyHotel);
  }, [onlyHotel]);
  const rooms = useRoomList(hotel?.id ?? '', { page: 1, pageSize: 100, sort: 'number', order: 'asc', search: search || undefined }, !!hotel);

  const submit = async () => {
    if (!hotel) return;
    setError(null);
    try {
      const added = await claim.mutateAsync({ id: device.id, body: { hotelId: hotel.id, roomId: room?.id ?? null, name: name.trim() || undefined } });
      onAdded(`${added.name} added to ${hotel.name}${room ? `, room ${room.number}` : ''}. The TV picks it up within a few seconds.`);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Dialog open onClose={claim.isPending ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Add this TV</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <DialogContentText>
            {title(device)} · code <strong>{device.pairingCode}</strong> on the TV screen
            {device.knownDevice ? `. This TV was added before as "${device.knownDevice.name}"; it keeps its history.` : '.'}
          </DialogContentText>
          {error && <Alert severity="error">{error}</Alert>}
          <Autocomplete
            options={hotels.data?.data ?? []}
            value={hotel}
            onChange={(_e, v) => { setHotel(v); setRoom(null); setRoomSearch(''); }}
            getOptionLabel={(h) => h.name}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            loading={hotels.isLoading}
            renderInput={(p) => <TextField {...p} label="Hotel" required autoFocus />}
          />
          <Autocomplete
            options={rooms.data?.data ?? []}
            value={room}
            disabled={!hotel}
            onChange={(_e, v) => setRoom(v)}
            onInputChange={(_e, v, reason) => { if (reason === 'input') setRoomSearch(v); }}
            filterOptions={(x) => x}
            getOptionLabel={(r) => `Room ${r.number}${r.floor ? ` · floor ${r.floor}` : ''}${r.deviceCount ? ` · ${r.deviceCount} TV${r.deviceCount === 1 ? '' : 's'} already` : ''}`}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            loading={rooms.isFetching}
            noOptionsText="No rooms found"
            renderInput={(p) => <TextField {...p} label="Room (optional)" helperText="Leave empty for a lobby or common-area TV" />}
          />
          <TextField
            label="Name (optional)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            slotProps={{ htmlInput: { maxLength: 120 } }}
            helperText={room ? `Defaults to "Room ${room.number}"` : 'Defaults to the TV model'}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={claim.isPending}>Cancel</Button>
        <Button variant="contained" disabled={!hotel} loading={claim.isPending} onClick={() => void submit()}>Add TV</Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * New TVs that switched on and wait to be added. Staff pick a hotel and room; no codes are typed
 * anywhere. Hidden when nothing is waiting.
 */
export function PendingDevicesPanel() {
  const pending = usePendingDevices();
  const { dismiss } = usePendingDeviceMutations();
  const [adding, setAdding] = useState<PendingDevice | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const list = pending.data ?? [];

  if (!list.length && !notice) return null;
  return (
    <Card sx={{ mb: 3 }} role="region" aria-label="New TVs waiting to be added">
      <CardContent>
        <Typography variant="h6" sx={{ mb: 0.5 }}>New TVs waiting to be added{list.length ? ` (${list.length})` : ''}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          These TVs have the launcher installed and are asking to join. Match the code on the TV screen, then add it to a hotel and room. Until then they get no access.
        </Typography>
        {notice && <Alert severity="success" onClose={() => setNotice(null)} sx={{ mb: 2 }}>{notice}</Alert>}
        <Stack spacing={1.5}>
          {list.map((d) => (
            <Stack
              key={d.id}
              role="group"
              aria-label={`${title(d)} ${d.pairingCode}`}
              direction={{ xs: 'column', md: 'row' }}
              spacing={2}
              sx={{ p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1, alignItems: { md: 'center' } }}
            >
              <TvOutlined color={d.online ? 'primary' : 'disabled'} />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <Typography sx={{ fontWeight: 600 }}>{title(d)}</Typography>
                  <Chip size="small" label={d.pairingCode} variant="outlined" sx={{ fontFamily: 'monospace', fontWeight: 600 }} />
                  <Chip size="small" label={d.online ? 'Online' : `Last seen ${formatRelative(d.lastSeenAt)}`} color={d.online ? 'success' : 'default'} />
                  {d.knownDevice && <Chip size="small" color="info" label={`Was "${d.knownDevice.name}"${d.knownDevice.hotelName ? ` at ${d.knownDevice.hotelName}` : ''}`} />}
                </Stack>
                <Typography variant="body2" color="text.secondary" sx={{ wordBreak: 'break-all' }}>
                  {[d.ipAddress && `IP ${d.ipAddress}`, d.serial && `Serial ${d.serial}`, d.macAddress && `MAC ${d.macAddress}`, d.androidVersion && `Android ${d.androidVersion}`, `first seen ${formatRelative(d.firstSeenAt)}`]
                    .filter(Boolean)
                    .join(' · ')}
                </Typography>
              </Box>
              <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
                <Button variant="contained" onClick={() => setAdding(d)}>Add to hotel</Button>
                <Button color="inherit" disabled={dismiss.isPending} onClick={() => dismiss.mutate(d.id)}>Dismiss</Button>
              </Stack>
            </Stack>
          ))}
        </Stack>
      </CardContent>
      {adding && <AddTvDialog device={adding} onClose={() => setAdding(null)} onAdded={setNotice} />}
    </Card>
  );
}
