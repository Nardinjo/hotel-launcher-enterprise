import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Button, Card, CardContent, Checkbox, MenuItem, Stack, Switch, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import type { HotelAppInput, ManagedApp } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { QueryState } from '../../components/QueryState';
import { useAppMutations } from '../../hooks/appQueries';
import { useHotelOptions } from '../../hooks/fleetQueries';

const ONLY_SHOW = '';

/**
 * Which hotels get the app, which version their TVs install and whether it is on the home screen.
 * Moving a hotel to an older version rolls its TVs back.
 */
export function HotelsTab({ app, editable }: { app: ManagedApp; editable: boolean }) {
  const hotels = useHotelOptions();
  const { setHotels } = useAppMutations();
  const initialKey = JSON.stringify(app.hotels.map((h): HotelAppInput => ({ hotelId: h.hotelId, releaseId: h.releaseId, showOnHome: h.showOnHome })));
  const initial = useMemo(() => new Map((JSON.parse(initialKey) as HotelAppInput[]).map((h) => [h.hotelId, h])), [initialKey]);
  const [rows, setRows] = useState(initial);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => setRows(initial), [initial]);

  const latest = app.releases[0]?.id ?? null;
  const serialise = (m: Map<string, HotelAppInput>) => JSON.stringify([...m.values()].sort((a, b) => a.hotelId.localeCompare(b.hotelId)));
  const dirty = serialise(rows) !== serialise(initial);
  const change = (hotelId: string, next: HotelAppInput | null) => {
    setMessage(null);
    setRows((r) => {
      const m = new Map(r);
      if (next) m.set(hotelId, next);
      else m.delete(hotelId);
      return m;
    });
  };

  const save = async () => {
    setMessage(null);
    try {
      await setHotels.mutateAsync({ id: app.id, hotels: [...rows.values()] });
      setMessage({ ok: true, text: 'Saved. The TVs of the hotels you changed are updating now.' });
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
    }
  };

  return (
    <Card>
      <CardContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {app.releases.length
            ? 'TVs download and install the version you choose for their hotel. Choosing an older version rolls them back. Taking a hotel off removes the app from its home screen; TVs keep it installed.'
            : 'This app is not uploaded, so TVs show it only where it is already installed. Taking a hotel off removes it from the home screen.'}
        </Typography>
        {message && <Alert severity={message.ok ? 'success' : 'error'} onClose={() => setMessage(null)} sx={{ mb: 2 }}>{message.text}</Alert>}
        <QueryState isLoading={hotels.isLoading} error={hotels.error} onRetry={() => void hotels.refetch()}>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell padding="checkbox" />
                  <TableCell>Hotel</TableCell>
                  <TableCell sx={{ minWidth: 220 }}>Version on TVs</TableCell>
                  <TableCell>On home screen</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {hotels.data?.data.map((h) => {
                  const row = rows.get(h.id);
                  return (
                    <TableRow key={h.id}>
                      <TableCell padding="checkbox">
                        <Checkbox
                          checked={!!row}
                          disabled={!editable}
                          onChange={(e) => change(h.id, e.target.checked ? { hotelId: h.id, releaseId: latest, showOnHome: true } : null)}
                          slotProps={{ input: { 'aria-label': h.name } }}
                        />
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2">{h.name}</Typography>
                        <Typography variant="caption" color="text.secondary">{h.deviceCount} {h.deviceCount === 1 ? 'TV' : 'TVs'}</Typography>
                      </TableCell>
                      <TableCell>
                        {row && (
                          <TextField
                            select
                            size="small"
                            fullWidth
                            value={row.releaseId ?? ONLY_SHOW}
                            disabled={!editable}
                            onChange={(e) => change(h.id, { ...row, releaseId: e.target.value || null })}
                            slotProps={{ htmlInput: { 'aria-label': `Version for ${h.name}` } }}
                          >
                            {app.releases.map((r, i) => (
                              <MenuItem key={r.id} value={r.id}>{r.versionName || r.versionCode} (code {r.versionCode}){i === 0 ? ' · latest' : ''}</MenuItem>
                            ))}
                            <MenuItem value={ONLY_SHOW}>Don’t install; show where already installed</MenuItem>
                          </TextField>
                        )}
                      </TableCell>
                      <TableCell>
                        {row && (
                          <Switch
                            checked={row.showOnHome}
                            disabled={!editable}
                            onChange={(e) => change(h.id, { ...row, showOnHome: e.target.checked })}
                            slotProps={{ input: { 'aria-label': `Show on home screen in ${h.name}` } }}
                          />
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
          {hotels.data?.data.length === 0 && <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>No hotels yet.</Typography>}
        </QueryState>
        {editable && (
          <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
            <Button variant="contained" disabled={!dirty} loading={setHotels.isPending} onClick={() => void save()}>Save hotels</Button>
            {dirty && <Button onClick={() => setRows(initial)}>Undo</Button>}
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}
