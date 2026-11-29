import { useState } from 'react';
import { Card, CardContent, Chip, MenuItem, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material';
import type { ManagedApp } from '@hle/shared';
import { QueryState } from '../../components/QueryState';
import { useAppInstalls } from '../../hooks/appQueries';
import { formatRelative } from '../../utils/format';
import { InstallStateChip, installSummaryText } from './appStatus';
import { SpacerRow, useVirtualRows } from '../../components/VirtualRows';

/** What each TV of the hotels using the app has installed, as the TVs last reported. */
export function InstallsTab({ app }: { app: ManagedApp }) {
  const [hotelId, setHotelId] = useState('');
  const installs = useAppInstalls(app.id, hotelId);
  const rows = installs.data ?? [];
  const virtual = useVirtualRows(rows.length, 57);
  const needsOwner = rows.some((r) => r.state === 'needs_device_owner');

  if (!app.hotels.length) {
    return <Card><CardContent><Typography variant="body2" color="text.secondary">No hotel uses this app yet. Choose hotels on the Hotels tab.</Typography></CardContent></Card>;
  }
  return (
    <Stack spacing={2}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
        <TextField select size="small" label="Hotel" value={hotelId} onChange={(e) => setHotelId(e.target.value)} sx={{ minWidth: 240 }} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
          <MenuItem value="">All hotels</MenuItem>
          {app.hotels.map((h) => <MenuItem key={h.hotelId} value={h.hotelId}>{h.hotelName}</MenuItem>)}
        </TextField>
        {!hotelId && <Typography variant="body2" color="text.secondary">{installSummaryText(app.installs, true, app.releases.length === 0)}</Typography>}
      </Stack>
      {needsOwner && (
        <Card variant="outlined">
          <CardContent>
            <Typography variant="body2">
              Some TVs cannot install apps by themselves. Android only allows silent installs when the launcher is the device owner. Set it once per TV
              during setup with <code>adb shell dpm set-device-owner com.hle.launcher/.security.LauncherAdminReceiver</code> (the TV must have no Google
              account yet), or install the app on those TVs by hand.
            </Typography>
          </CardContent>
        </Card>
      )}
      <Card>
        <QueryState isLoading={installs.isLoading} error={installs.error} onRetry={() => void installs.refetch()}>
          {rows.length === 0 ? (
            <Typography variant="body2" color="text.secondary" sx={{ p: 3 }}>No TVs in {hotelId ? 'this hotel' : 'these hotels'}.</Typography>
          ) : (
            <TableContainer ref={virtual.scrollRef} sx={{ maxHeight: virtual.maxHeight }}>
              <Table size="small" stickyHeader={virtual.virtual} {...virtual.tableProps}>
                <TableHead>
                  <TableRow>
                    <TableCell>TV</TableCell>
                    <TableCell>Hotel</TableCell>
                    <TableCell>Installed</TableCell>
                    <TableCell>Should have</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Last report</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  <SpacerRow height={virtual.padTop} colSpan={6} />
                  {virtual.indexes.map((i) => rows[i]!).map((r, n) => (
                    <TableRow key={r.deviceId} ref={virtual.measure} data-index={virtual.indexes[n]}>
                      <TableCell>
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                          <Typography variant="body2">{r.deviceName}</Typography>
                          {!r.online && <Chip size="small" label="Offline" />}
                        </Stack>
                        {r.roomNumber && <Typography variant="caption" color="text.secondary">Room {r.roomNumber}</Typography>}
                      </TableCell>
                      <TableCell>{r.hotelName}</TableCell>
                      <TableCell>{r.versionCode === null ? '—' : `${r.versionName || r.versionCode} (${r.versionCode})`}</TableCell>
                      <TableCell>{r.targetVersionCode === null ? 'Any' : `Code ${r.targetVersionCode}`}</TableCell>
                      <TableCell>
                        <InstallStateChip state={r.state} />
                        {r.error && <Typography variant="caption" color="error" sx={{ display: 'block', mt: 0.5 }}>{r.error}</Typography>}
                      </TableCell>
                      <TableCell>{formatRelative(r.reportedAt)}</TableCell>
                    </TableRow>
                  ))}
                  <SpacerRow height={virtual.padBottom} colSpan={6} />
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </QueryState>
      </Card>
    </Stack>
  );
}
