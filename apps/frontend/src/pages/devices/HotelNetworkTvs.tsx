import { useState } from 'react';
import { Alert, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { QueryState } from '../../components/QueryState';
import { useDeviceList } from '../../hooks/fleetQueries';
import { LaptopInstaller } from './LaptopInstaller';
import { NearbyTvs } from './NearbyTvs';
import { LAN_MIN_VERSION, relayCandidates } from './lanRelay';

/**
 * Adds TVs on a hotel's network from the dashboard: a TV of that hotel that already has Hotel Launcher
 * looks for new TVs (USB debugging on) and installs it on the one picked. Someone at the new TV presses
 * OK when it asks. Only a hotel's first TV needs the laptop.
 */
export function HotelNetworkTvs({ hotelId, roomId, onAdded }: { hotelId: string; roomId?: string | null; onAdded?: (text: string) => void }) {
  const devices = useDeviceList({ page: 1, pageSize: 200, sort: 'status', order: 'asc', hotelId }, !!hotelId);
  const candidates = relayCandidates(devices.data?.data ?? []);
  const [chosen, setChosen] = useState('');
  const relay = candidates.find((d) => d.id === chosen) ?? candidates[0];

  return (
    <QueryState isLoading={devices.isLoading} error={devices.error} onRetry={() => void devices.refetch()}>
      {relay ? (
        <Stack spacing={2}>
          <Typography variant="body2">
            On the new TV, turn on <strong>Developer options</strong> (press <em>Build</em> 7 times under Settings &gt; About), then{' '}
            <strong>USB debugging</strong> and <strong>Network debugging</strong>. It shows up below. Press <strong>Install</strong>, then at the
            TV tick &quot;Always allow&quot; and press OK with the remote.
          </Typography>
          {candidates.length > 1 && (
            <TextField select size="small" label="Look from" value={relay.id} onChange={(e) => setChosen(e.target.value)} helperText="A TV on the same network as the new one">
              {candidates.map((d) => (
                <MenuItem key={d.id} value={d.id}>{d.name}{d.roomNumber ? `, room ${d.roomNumber}` : ''}</MenuItem>
              ))}
            </TextField>
          )}
          <NearbyTvs key={relay.id} device={relay} roomId={roomId} onlyNew autoScan onAdded={onAdded} />
        </Stack>
      ) : (
        <Stack spacing={2}>
          <Alert severity="info">
            {(devices.data?.data.length ?? 0) > 0
              ? `No TV of this hotel can set up others right now. It needs a TV that is switched on with Hotel Launcher ${LAN_MIN_VERSION} or newer. Switch one on, or update it, and open this again.`
              : 'This hotel has no TV with Hotel Launcher yet. Set up the first one from a laptop, then add the others from here.'}
          </Alert>
          <LaptopInstaller />
        </Stack>
      )}
    </QueryState>
  );
}
