import { useEffect, useState } from 'react';
import { Alert, Button, Card, CardContent, Checkbox, List, ListItem, ListItemButton, ListItemIcon, ListItemText, Stack, Typography } from '@mui/material';
import type { Theme } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useHotelOptions } from '../../hooks/fleetQueries';
import { useThemeMutations } from '../../hooks/themeQueries';

/** Which hotels use the theme; changing it switches their TVs straight away. */
export function ThemeHotels({ theme }: { theme: Theme }) {
  const { can } = useAuth();
  const hotels = useHotelOptions();
  const { setHotels } = useThemeMutations();
  const current = theme.hotels.map((h) => h.id);
  const [chosen, setChosen] = useState<string[]>(current);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const currentKey = current.join(',');
  useEffect(() => setChosen(currentKey ? currentKey.split(',') : []), [currentKey]);
  const canAssign = can('branding.publish');
  const dirty = [...chosen].sort().join(',') !== [...current].sort().join(',');
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  const save = async () => {
    setMessage(null);
    try {
      await setHotels.mutateAsync({ id: theme.id, hotelIds: chosen });
      setMessage({ ok: true, text: 'Saved. The TVs of the hotels you changed are switching now.' });
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
    }
  };

  return (
    <Card>
      <CardContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          A hotel uses one theme. Choosing this theme for a hotel moves it off its current one; clearing a hotel returns its TVs to the built-in look.
        </Typography>
        {theme.publishedVersion === null && <Alert severity="info" sx={{ mb: 2 }}>Publish the theme before giving it to hotels.</Alert>}
        {message && <Alert severity={message.ok ? 'success' : 'error'} onClose={() => setMessage(null)} sx={{ mb: 2 }}>{message.text}</Alert>}
        <QueryState isLoading={hotels.isLoading} error={hotels.error} onRetry={() => void hotels.refetch()}>
          <List dense disablePadding sx={{ maxWidth: 640 }}>
            {hotels.data?.data.map((h) => {
              const other = h.themeId && h.themeId !== theme.id ? h.themeName : null;
              return (
                <ListItem key={h.id} disablePadding divider>
                  <ListItemButton onClick={() => toggle(h.id)} disabled={!canAssign || theme.publishedVersion === null}>
                    <ListItemIcon sx={{ minWidth: 40 }}><Checkbox edge="start" checked={chosen.includes(h.id)} tabIndex={-1} disableRipple slotProps={{ input: { 'aria-label': h.name } }} /></ListItemIcon>
                    <ListItemText primary={h.name} secondary={`${h.deviceCount} ${h.deviceCount === 1 ? 'TV' : 'TVs'}${other ? ` · now uses ${other}` : !h.themeId ? ' · built-in look' : ''}`} />
                  </ListItemButton>
                </ListItem>
              );
            })}
          </List>
          {hotels.data?.data.length === 0 && <Typography variant="body2" color="text.secondary">No hotels yet.</Typography>}
        </QueryState>
        {canAssign && (
          <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
            <Button variant="contained" disabled={!dirty} loading={setHotels.isPending} onClick={() => void save()}>Save hotels</Button>
            {dirty && <Button onClick={() => setChosen(current)}>Undo</Button>}
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}
