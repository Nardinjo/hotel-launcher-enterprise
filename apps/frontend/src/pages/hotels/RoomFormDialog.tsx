import { useEffect, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, FormHelperText, MenuItem, Stack, Switch, TextField } from '@mui/material';
import type { Room, RoomInput } from '@hle/shared';
import { ROOM_STATUSES } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { useRoomMutations } from '../../hooks/fleetQueries';

export const ROOM_STATUS_LABEL: Record<Room['status'], string> = { available: 'Available', maintenance: 'Maintenance', out_of_order: 'Out of order' };

const empty = (): Required<RoomInput> => ({ number: '', floor: '', roomType: '', status: 'available', occupied: false, notes: '' });

export function RoomFormDialog({ hotelId, open, room, onClose }: { hotelId: string; open: boolean; room: Room | null; onClose: () => void }) {
  const { create, update } = useRoomMutations(hotelId);
  const [v, setV] = useState(empty);
  const [error, setError] = useState<string | null>(null);
  const busy = create.isPending || update.isPending;

  useEffect(() => {
    if (!open) return;
    setError(null);
    setV(room ? { number: room.number, floor: room.floor, roomType: room.roomType, status: room.status, occupied: room.occupied, notes: room.notes } : empty());
  }, [open, room]);

  const set = <K extends keyof RoomInput>(k: K, value: RoomInput[K]) => setV((p) => ({ ...p, [k]: value }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!v.number.trim()) { setError('Room number is required'); return; }
    setError(null);
    const body = { ...v, number: v.number.trim(), floor: v.floor.trim(), roomType: v.roomType.trim() };
    try {
      if (room) await update.mutateAsync({ id: room.id, body });
      else await create.mutateAsync(body);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth>
      <form onSubmit={submit} noValidate>
        <DialogTitle>{room ? `Edit room ${room.number}` : 'New room'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: '1fr 1fr' }}>
              <TextField label="Room number" value={v.number} onChange={(e) => set('number', e.target.value)} autoFocus required slotProps={{ htmlInput: { maxLength: 32 } }} />
              <TextField label="Floor" value={v.floor} onChange={(e) => set('floor', e.target.value)} slotProps={{ htmlInput: { maxLength: 16 } }} />
            </Box>
            <TextField label="Room type" placeholder="Deluxe double" value={v.roomType} onChange={(e) => set('roomType', e.target.value)} slotProps={{ htmlInput: { maxLength: 64 } }} />
            <TextField select label="Status" value={v.status} onChange={(e) => set('status', e.target.value as Room['status'])}>
              {ROOM_STATUSES.map((s) => <MenuItem key={s} value={s}>{ROOM_STATUS_LABEL[s]}</MenuItem>)}
            </TextField>
            <Box>
              <FormControlLabel control={<Switch checked={v.occupied} disabled={!!room?.currentStay} onChange={(e) => set('occupied', e.target.checked)} />} label="Occupied" />
              {room?.currentStay && <FormHelperText>{room.currentStay.guestName} is checked in. Check the guest out from the room panel to free the room.</FormHelperText>}
            </Box>
            <TextField label="Notes" value={v.notes} onChange={(e) => set('notes', e.target.value)} multiline minRows={2} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" variant="contained" loading={busy}>{room ? 'Save' : 'Add room'}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
