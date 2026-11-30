import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItem,
  ListItemText,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import EditOutlined from '@mui/icons-material/EditOutlined';
import LoginOutlined from '@mui/icons-material/LoginOutlined';
import LogoutOutlined from '@mui/icons-material/LogoutOutlined';
import SendOutlined from '@mui/icons-material/SendOutlined';
import TvOutlined from '@mui/icons-material/TvOutlined';
import { Link as RouterLink } from 'react-router-dom';
import type { Hotel, Room, RoomStay } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useRoom, useRoomMutations, useRoomStays } from '../../hooks/fleetQueries';
import { formatDateTime } from '../../utils/format';
import { hotelToday, languageName } from '../../utils/languages';
import { ROOM_STATUS_LABEL } from './RoomFormDialog';
import { HotelNetworkTvs } from '../devices/HotelNetworkTvs';

const HISTORY_PAGE_SIZE = 10;

const formatDate = (d: string | null) =>
  d ? new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : null;

function checkInSchema(today: string) {
  return z.object({
    guestName: z.string().trim().min(1, 'Enter the guest name').max(120),
    language: z.string(),
    departureDate: z.string().refine((v) => v === '' || v >= today, 'Departure cannot be before today'),
    notes: z.string().max(2000),
  });
}
type CheckInValues = z.infer<ReturnType<typeof checkInSchema>>;

function CheckInForm({ hotel, room, onDone }: { hotel: Hotel; room: Room; onDone: () => void }) {
  const { checkIn } = useRoomMutations(hotel.id);
  const [error, setError] = useState<string | null>(null);
  const today = hotelToday(hotel.timezone);
  const { control, handleSubmit, reset, formState: { errors } } = useForm<CheckInValues>({
    resolver: zodResolver(checkInSchema(today)),
    defaultValues: { guestName: '', language: '', departureDate: '', notes: '' },
  });
  useEffect(() => { reset(); setError(null); }, [room.id, reset]);

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await checkIn.mutateAsync({
        id: room.id,
        body: { guestName: v.guestName.trim(), language: v.language || null, departureDate: v.departureDate || null, notes: v.notes.trim() || undefined },
      });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    }
  });

  if (room.status === 'out_of_order') return <Alert severity="warning">This room is out of order. Set it back to available before checking a guest in.</Alert>;

  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      <Stack spacing={2}>
        {error && <Alert severity="error">{error}</Alert>}
        <Controller name="guestName" control={control} render={({ field }) => (
          <TextField {...field} label="Guest name" required error={!!errors.guestName} helperText={errors.guestName?.message ?? 'Shown on the TV welcome screen'} slotProps={{ htmlInput: { maxLength: 120 } }} />
        )} />
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
          <Controller name="language" control={control} render={({ field }) => (
            <TextField {...field} select label="TV language">
              <MenuItem value="">Hotel default ({languageName(hotel.defaultLanguage)})</MenuItem>
              {hotel.guestLanguages.filter((c) => c !== hotel.defaultLanguage).map((c) => <MenuItem key={c} value={c}>{languageName(c)}</MenuItem>)}
            </TextField>
          )} />
          <Controller name="departureDate" control={control} render={({ field }) => (
            <TextField {...field} type="date" label="Departure" error={!!errors.departureDate} helperText={errors.departureDate?.message} slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: today } }} />
          )} />
        </Box>
        <Controller name="notes" control={control} render={({ field }) => (
          <TextField {...field} label="Notes for staff" multiline minRows={2} slotProps={{ htmlInput: { maxLength: 2000 } }} />
        )} />
        <Button type="submit" variant="contained" startIcon={<LoginOutlined />} loading={checkIn.isPending} sx={{ alignSelf: 'flex-start' }}>Check in</Button>
      </Stack>
    </form>
  );
}

function CurrentGuest({ hotel, stay, canEdit, onCheckOut }: { hotel: Hotel; stay: RoomStay; canEdit: boolean; onCheckOut: () => void }) {
  const rows: [string, string][] = [
    ['Arrived', formatDate(stay.arrivalDate)!],
    ['Departs', formatDate(stay.departureDate) ?? 'Not set'],
    ['TV language', languageName(stay.language ?? hotel.defaultLanguage) + (stay.language ? '' : ' (hotel default)')],
    ['Checked in', `${formatDateTime(stay.checkedInAt)}${stay.checkedInBy ? ` by ${stay.checkedInBy}` : ''}`],
  ];
  return (
    <Card variant="outlined">
      <CardContent>
        <Typography variant="h6" sx={{ mb: 1 }}>{stay.guestName}</Typography>
        <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 2, rowGap: 0.5 }}>
          {rows.map(([k, v]) => (
            <Box key={k} sx={{ display: 'contents' }}>
              <Typography component="dt" variant="body2" color="text.secondary">{k}</Typography>
              <Typography component="dd" variant="body2" sx={{ m: 0 }}>{v}</Typography>
            </Box>
          ))}
        </Box>
        {stay.notes && <Typography variant="body2" sx={{ mt: 1.5, whiteSpace: 'pre-wrap' }}>{stay.notes}</Typography>}
        {canEdit && <Button variant="outlined" color="primary" startIcon={<LogoutOutlined />} onClick={onCheckOut} sx={{ mt: 2 }}>Check out</Button>}
      </CardContent>
    </Card>
  );
}

function StayHistory({ hotelId, roomId }: { hotelId: string; roomId: string }) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [roomId]);
  const stays = useRoomStays(hotelId, roomId, page, HISTORY_PAGE_SIZE);
  const past = stays.data?.data;
  const totalPages = stays.data?.meta.totalPages ?? 1;
  return (
    <QueryState isLoading={stays.isLoading} error={stays.error} onRetry={() => void stays.refetch()}>
      {past && past.length === 0 && <Typography variant="body2" color="text.secondary">No guests have stayed in this room yet.</Typography>}
      {past && past.length > 0 && (
        <>
          <List dense disablePadding>
            {past.map((s) => (
              <ListItem key={s.id} disableGutters divider>
                <ListItemText
                  primary={<>{s.guestName}{!s.checkedOutAt && <Chip size="small" color="primary" variant="outlined" label="In room" sx={{ ml: 1 }} />}</>}
                  secondary={`${formatDate(s.arrivalDate)} to ${s.checkedOutAt ? formatDateTime(s.checkedOutAt) : (formatDate(s.departureDate) ?? 'open')}${s.checkedOutBy ? ` · out by ${s.checkedOutBy}` : ''}`}
                />
              </ListItem>
            ))}
          </List>
          {totalPages > 1 && (
            <Stack direction="row" spacing={1} sx={{ mt: 1, alignItems: 'center' }}>
              <Button size="small" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Newer</Button>
              <Typography variant="caption" color="text.secondary">Page {page} of {totalPages}</Typography>
              <Button size="small" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Older</Button>
            </Stack>
          )}
        </>
      )}
    </QueryState>
  );
}

export function RoomDrawer({ hotel, roomId, onClose, onEdit }: { hotel: Hotel; roomId: string | null; onClose: () => void; onEdit: (room: Room) => void }) {
  const { can } = useAuth();
  const room = useRoom(hotel.id, roomId);
  const { checkOut } = useRoomMutations(hotel.id);
  const [confirmOut, setConfirmOut] = useState(false);
  const [addingTv, setAddingTv] = useState(false);
  const canEdit = can('rooms.update');
  const r = room.data;

  return (
    <Drawer anchor="right" open={!!roomId} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 440 } } } }}>
      <Stack direction="row" sx={{ alignItems: 'center', px: 2.5, py: 2, gap: 1 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="h6" component="h2">Room {r?.number ?? ''}</Typography>
          {r && (
            <Typography variant="body2" color="text.secondary" noWrap>
              {[r.floor && `Floor ${r.floor}`, r.roomType, r.deviceCount ? `${r.onlineDeviceCount} of ${r.deviceCount} TVs online` : 'No TV assigned'].filter(Boolean).join(' · ')}
            </Typography>
          )}
        </Box>
        {r && canEdit && <IconButton aria-label="Edit room" onClick={() => onEdit(r)}><EditOutlined /></IconButton>}
        <IconButton aria-label="Close" onClick={onClose}><CloseIcon /></IconButton>
      </Stack>
      <Divider />
      <Box sx={{ p: 2.5, overflowY: 'auto' }}>
        <QueryState isLoading={room.isLoading} error={room.error} onRetry={() => void room.refetch()}>
          {r && (
            <Stack spacing={3}>
              <Stack direction="row" spacing={1}>
                <Chip size="small" variant="outlined" label={ROOM_STATUS_LABEL[r.status]} color={r.status === 'available' ? 'default' : r.status === 'out_of_order' ? 'error' : 'warning'} />
                <Chip size="small" variant={r.occupied ? 'filled' : 'outlined'} color={r.occupied ? 'primary' : 'default'} label={r.occupied ? 'Occupied' : 'Vacant'} />
              </Stack>
              {r.notes && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{r.notes}</Typography>}
              {can('devices.update') && (
                <Button variant={r.deviceCount ? 'outlined' : 'contained'} startIcon={<TvOutlined />} onClick={() => setAddingTv(true)} sx={{ alignSelf: 'flex-start' }}>
                  Add TV to this room
                </Button>
              )}
              {can('messages.send') && r.deviceCount > 0 && (
                <Button
                  component={RouterLink}
                  to={`/messages?${new URLSearchParams({ compose: '1', hotelId: hotel.id, roomId: r.id, room: r.number }).toString()}`}
                  variant="outlined"
                  startIcon={<SendOutlined />}
                  sx={{ alignSelf: 'flex-start' }}
                >
                  Send a message to this room
                </Button>
              )}
              <Box>
                <Typography variant="subtitle2" sx={{ mb: 1.5 }}>Current guest</Typography>
                {r.currentStay ? (
                  <CurrentGuest hotel={hotel} stay={r.currentStay} canEdit={canEdit} onCheckOut={() => setConfirmOut(true)} />
                ) : canEdit ? (
                  <>
                    {r.occupied && <Alert severity="info" sx={{ mb: 2 }}>This room is marked occupied without a checked-in guest. Checking a guest in links the stay to the room.</Alert>}
                    <CheckInForm hotel={hotel} room={r} onDone={() => undefined} />
                  </>
                ) : (
                  <Typography variant="body2" color="text.secondary">No guest is checked in.</Typography>
                )}
              </Box>
              <Box>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>Stay history</Typography>
                <StayHistory hotelId={hotel.id} roomId={r.id} />
              </Box>
            </Stack>
          )}
        </QueryState>
      </Box>
      {addingTv && r && (
        <Dialog open onClose={() => setAddingTv(false)} maxWidth="sm" fullWidth>
          <DialogTitle>Add a TV to room {r.number}</DialogTitle>
          <DialogContent>
            <HotelNetworkTvs hotelId={hotel.id} roomId={r.id} onAdded={() => void room.refetch()} />
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setAddingTv(false)}>Close</Button>
          </DialogActions>
        </Dialog>
      )}
      <ConfirmDialog
        open={confirmOut}
        title={`Check out ${r?.currentStay?.guestName ?? 'the guest'}?`}
        message={`Room ${r?.number ?? ''} becomes vacant and its TV goes back to the standard welcome screen.`}
        confirmLabel="Check out"
        onConfirm={() => checkOut.mutateAsync(r!.id)}
        onClose={() => setConfirmOut(false)}
      />
    </Drawer>
  );
}
