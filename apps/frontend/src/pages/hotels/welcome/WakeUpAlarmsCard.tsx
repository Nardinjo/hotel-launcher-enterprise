import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CardHeader,
  Chip,
  IconButton,
  List,
  ListItem,
  ListItemText,
  MenuItem,
  Stack,
  Switch,
  FormControlLabel,
  TextField,
  Typography,
} from '@mui/material';
import AlarmOffOutlined from '@mui/icons-material/AlarmOffOutlined';
import type { WakeUpAlarm } from '@hle/shared';
import { errorMessage } from '../../../api/client';
import { QueryState } from '../../../components/QueryState';
import { useRoomList } from '../../../hooks/fleetQueries';
import { useWakeUpAlarms, useWakeUpMutations } from '../../../hooks/wakeUpQueries';

/** "Today", "Tomorrow" or the date, from the hotel's point of view. */
export function alarmDay(a: Pick<WakeUpAlarm, 'date' | 'repeatDaily'>, today: string): string {
  if (a.repeatDaily) return 'Every day';
  if (a.date === today) return 'Today';
  const t = new Date(`${today}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  if (a.date === t.toISOString().slice(0, 10)) return 'Tomorrow';
  return a.date;
}

/** Today's date in the hotel's time zone. */
const hotelToday = (timeZone: string) => {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
};

/** Reception's view of the rooms' wake-up alarms: see them, set one for a room, turn one off. */
export function WakeUpAlarmsCard({ hotelId, timeZone, canEdit, alarmsOn }: { hotelId: string; timeZone: string; canEdit: boolean; alarmsOn: boolean }) {
  const alarms = useWakeUpAlarms(hotelId);
  const rooms = useRoomList(hotelId, { page: 1, pageSize: 200, sort: 'number', order: 'asc' }, canEdit);
  const { set, clear } = useWakeUpMutations(hotelId);
  const [roomId, setRoomId] = useState('');
  const [time, setTime] = useState('07:00');
  const [daily, setDaily] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = hotelToday(timeZone);

  const submit = async () => {
    setError(null);
    try {
      await set.mutateAsync({ roomId, body: { time, repeatDaily: daily } });
      setRoomId('');
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  const turnOff = async (id: string) => {
    setError(null);
    try {
      await clear.mutateAsync(id);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Card>
      <CardHeader title="Wake-up alarms" subheader="Set by guests on their TV or by reception here. Every TV in the room rings." slotProps={{ title: { variant: 'subtitle1', component: 'h2' } }} />
      <CardContent sx={{ pt: 0 }}>
        <Stack spacing={2}>
          {!alarmsOn && <Alert severity="info">The wake-up alarm is switched off above, so TVs do not ring. Turn it on and save first.</Alert>}
          <QueryState isLoading={alarms.isLoading} error={alarms.error} onRetry={() => void alarms.refetch()}>
            {alarms.data && alarms.data.length === 0 && <Typography variant="body2" color="text.secondary">No alarms set.</Typography>}
            {alarms.data && alarms.data.length > 0 && (
              <List dense disablePadding>
                {alarms.data.map((a) => (
                  <ListItem key={a.id} divider
                    secondaryAction={canEdit && (
                      <IconButton edge="end" aria-label={`Turn off the alarm in room ${a.roomNumber}`} disabled={clear.isPending} onClick={() => void turnOff(a.roomId)}><AlarmOffOutlined /></IconButton>
                    )}>
                    <ListItemText
                      primary={<><Box component="span" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{a.time}</Box> · Room {a.roomNumber}{a.guestName ? ` · ${a.guestName}` : ''}</>}
                      secondary={<>{alarmDay(a, today)} · {a.setBy === 'guest' ? 'set by the guest' : `set by ${a.setByEmail ?? 'staff'}`}</>}
                    />
                    <Chip size="small" variant="outlined" label={a.repeatDaily ? 'Daily' : 'Once'} sx={{ mr: 4 }} />
                  </ListItem>
                ))}
              </List>
            )}
          </QueryState>
          {canEdit && (
            <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', sm: '2fr 1fr auto auto' }, alignItems: 'center' }}>
              <TextField select size="small" label="Room" value={roomId} onChange={(e) => setRoomId(e.target.value)} disabled={!rooms.data}>
                {(rooms.data?.data ?? []).map((r) => (
                  <MenuItem key={r.id} value={r.id}>Room {r.number}{r.currentStay ? ` · ${r.currentStay.guestName}` : ''}</MenuItem>
                ))}
              </TextField>
              <TextField size="small" label="Wake at" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
              <FormControlLabel control={<Switch size="small" checked={daily} onChange={(e) => setDaily(e.target.checked)} />} label="Every day" />
              <Button variant="outlined" disabled={!roomId || !time || !alarmsOn} loading={set.isPending} onClick={() => void submit()}>Set alarm</Button>
            </Box>
          )}
          {error && <Alert severity="error">{error}</Alert>}
          <Typography variant="caption" color="text.secondary">Alarms are removed when the guest checks out.</Typography>
        </Stack>
      </CardContent>
    </Card>
  );
}
