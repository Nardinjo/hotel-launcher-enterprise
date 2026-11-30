import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import TvOutlined from '@mui/icons-material/TvOutlined';
import type { PendingDevice } from '@hle/shared';
import { useHotelOptions, usePendingDevices } from '../../hooks/fleetQueries';
import { HotelNetworkTvs } from './HotelNetworkTvs';
import { LaptopInstaller } from './LaptopInstaller';

export const tvTitle = (d: PendingDevice) => [d.manufacturer, d.model].filter(Boolean).join(' ') || 'Android TV';

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

/** Waiting TVs with this network address, the most recent first (a TV that restarted may be listed twice). */
export function waitingTvsAtIp(list: PendingDevice[], ip: string): PendingDevice[] {
  const wanted = ip.trim();
  return list
    .filter((d) => d.ipAddress.trim() === wanted)
    .sort((a, b) => Number(b.sameNetwork) - Number(a.sameNetwork) || b.lastSeenAt.localeCompare(a.lastSeenAt));
}

/** Waiting TVs on the viewer's network that are switched on. */
export const waitingTvsOnMyNetwork = (list: PendingDevice[]) => list.filter((d) => d.sameNetwork && d.online);


function TvRow({ device, onChoose }: { device: PendingDevice; onChoose: (d: PendingDevice) => void }) {
  return (
    <Stack
      role="group"
      aria-label={`${tvTitle(device)} ${device.pairingCode}`}
      direction={{ xs: 'column', sm: 'row' }}
      spacing={1.5}
      sx={{ p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1, alignItems: { sm: 'center' } }}
    >
      <TvOutlined color={device.online ? 'primary' : 'disabled'} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Typography sx={{ fontWeight: 600 }}>{tvTitle(device)}</Typography>
          <Chip size="small" label={device.pairingCode} variant="outlined" sx={{ fontFamily: 'monospace', fontWeight: 600 }} />
          {!device.online && <Chip size="small" label="Switched off" />}
        </Stack>
        {device.ipAddress && <Typography variant="body2" color="text.secondary">IP {device.ipAddress}</Typography>}
      </Box>
      <Button variant="contained" onClick={() => onChoose(device)}>Choose room</Button>
    </Stack>
  );
}

/**
 * "Add TV": first, through a TV of the hotel that already has Hotel Launcher, find new TVs on its
 * network and install it there. Or find a TV that has Hotel Launcher on it, either on the viewer's own network (the TV and
 * the browser reach the server from the same internet address) or by the IP address shown on the TV,
 * then pick its room. TVs without Hotel Launcher need the laptop installer, explained on the last tab.
 */
export function FindTvDialog({ onClose, onChoose }: { onClose: () => void; onChoose: (d: PendingDevice) => void }) {
  const pending = usePendingDevices();
  const list = pending.data ?? [];
  const [tab, setTab] = useState(0);
  const hotels = useHotelOptions();
  const hotelList = hotels.data?.data ?? [];
  const [hotelId, setHotelId] = useState('');
  const hotel = hotelId || (hotelList.length === 1 ? hotelList[0]!.id : '');
  const [ip, setIp] = useState('');
  const nearby = waitingTvsOnMyNetwork(list);
  const ipValid = IPV4.test(ip.trim());
  const atIp = ipValid ? waitingTvsAtIp(list, ip) : [];

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Add a TV</DialogTitle>
      <DialogContent>
        <Tabs value={tab} onChange={(_e, v: number) => setTab(v)} variant="scrollable" sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}>
          <Tab label="Find on the hotel network" />
          <Tab label="TVs on my network" />
          <Tab label="Type the IP address" />
          <Tab label="Hotel's first TV" />
        </Tabs>

        {tab === 0 && (
          <Stack spacing={2}>
            {hotelList.length !== 1 && (
              <TextField select size="small" label="Hotel" value={hotel} onChange={(e) => setHotelId(e.target.value)}>
                {hotelList.map((h) => <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>)}
              </TextField>
            )}
            {hotel ? <HotelNetworkTvs key={hotel} hotelId={hotel} /> : <Typography variant="body2" color="text.secondary">Pick the hotel the TV is in.</Typography>}
          </Stack>
        )}

        {tab === 1 && (
          <Stack spacing={1.5}>
            <Typography variant="body2" color="text.secondary">
              TVs that show the Hotel Launcher screen with a code and are on the same network as this computer.
            </Typography>
            {pending.isLoading ? null : nearby.length ? (
              nearby.map((d) => <TvRow key={d.id} device={d} onChoose={onChoose} />)
            ) : (
              <Alert severity="info">
                No TV is waiting on this network. Switch the TV on and check that it shows the Hotel Launcher screen with a code. If this
                computer uses a different internet connection than the TVs (for example mobile data), use <strong>Type the IP address</strong>.
              </Alert>
            )}
          </Stack>
        )}

        {tab === 2 && (
          <Stack spacing={1.5}>
            <TextField
              label="TV IP address"
              placeholder="192.168.1.101"
              value={ip}
              onChange={(e) => setIp(e.target.value)}
              autoFocus
              error={ip.trim() !== '' && !ipValid}
              helperText={ip.trim() !== '' && !ipValid ? 'Type it like 192.168.1.101' : 'On the TV: Settings > Network (or Network & Internet) > your Wi-Fi or Ethernet'}
              slotProps={{ htmlInput: { inputMode: 'decimal', maxLength: 15 } }}
            />
            {ipValid &&
              (atIp.length ? (
                atIp.map((d) => <TvRow key={d.id} device={d} onChoose={onChoose} />)
              ) : (
                <Alert severity="info">
                  No TV with address {ip.trim()} is waiting. Check that the TV shows the Hotel Launcher screen with a code. If Hotel Launcher is not
                  on the TV yet, use <strong>Find on the hotel network</strong>.
                </Alert>
              ))}
          </Stack>
        )}

        {tab === 3 && <LaptopInstaller />}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
