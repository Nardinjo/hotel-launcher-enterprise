import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Button, Card, CardContent, Checkbox, List, ListItem, ListItemButton, ListItemIcon, ListItemText, Stack, Typography } from '@mui/material';
import type { Hotel } from '@hle/shared';
import { errorMessage } from '../api/client';
import { useHotelOptions } from '../hooks/fleetQueries';
import { QueryState } from './QueryState';

interface Props {
  /** Hotels using the resource now. */
  assigned: string[];
  intro: ReactNode;
  canAssign: boolean;
  /** Shown instead of allowing changes, e.g. "Publish the theme first". */
  blockedReason?: string | null;
  /** The line under each hotel's name, e.g. which theme it uses now. */
  describe: (hotel: Hotel) => string;
  onSave: (hotelIds: string[]) => Promise<unknown>;
  saving: boolean;
}

/**
 * Picks which hotels use a shared resource (a theme, a channel lineup). A hotel uses one of each,
 * so choosing it here moves the hotel off whatever it used before.
 */
export function HotelAssignmentCard({ assigned, intro, canAssign, blockedReason, describe, onSave, saving }: Props) {
  const hotels = useHotelOptions();
  const [chosen, setChosen] = useState<string[]>(assigned);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const assignedKey = assigned.join(',');
  useEffect(() => setChosen(assignedKey ? assignedKey.split(',') : []), [assignedKey]);
  const dirty = [...chosen].sort().join(',') !== [...assigned].sort().join(',');
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  const save = async () => {
    setMessage(null);
    try {
      await onSave(chosen);
      setMessage({ ok: true, text: 'Saved. The TVs of the hotels you changed are updating now.' });
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
    }
  };

  return (
    <Card>
      <CardContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{intro}</Typography>
        {blockedReason && <Alert severity="info" sx={{ mb: 2 }}>{blockedReason}</Alert>}
        {message && <Alert severity={message.ok ? 'success' : 'error'} onClose={() => setMessage(null)} sx={{ mb: 2 }}>{message.text}</Alert>}
        <QueryState isLoading={hotels.isLoading} error={hotels.error} onRetry={() => void hotels.refetch()}>
          <List dense disablePadding sx={{ maxWidth: 640 }}>
            {hotels.data?.data.map((h) => (
              <ListItem key={h.id} disablePadding divider>
                <ListItemButton onClick={() => toggle(h.id)} disabled={!canAssign || !!blockedReason}>
                  <ListItemIcon sx={{ minWidth: 40 }}><Checkbox edge="start" checked={chosen.includes(h.id)} tabIndex={-1} disableRipple slotProps={{ input: { 'aria-label': h.name } }} /></ListItemIcon>
                  <ListItemText primary={h.name} secondary={`${h.deviceCount} ${h.deviceCount === 1 ? 'TV' : 'TVs'}${describe(h) ? ` · ${describe(h)}` : ''}`} />
                </ListItemButton>
              </ListItem>
            ))}
          </List>
          {hotels.data?.data.length === 0 && <Typography variant="body2" color="text.secondary">No hotels yet.</Typography>}
        </QueryState>
        {canAssign && (
          <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
            <Button variant="contained" disabled={!dirty} loading={saving} onClick={() => void save()}>Save hotels</Button>
            {dirty && <Button onClick={() => setChosen(assigned)}>Undo</Button>}
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}
