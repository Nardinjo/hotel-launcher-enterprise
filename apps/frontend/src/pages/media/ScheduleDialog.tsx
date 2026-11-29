import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Alert, Autocomplete, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, FormHelperText, FormLabel, MenuItem,
  Stack, Switch, TextField, ToggleButton, ToggleButtonGroup,
} from '@mui/material';
import {
  DEVICE_TAG_PATTERN, IDLE_MINUTES, MEDIA_PLACEMENTS, TIME_OF_DAY_PATTERN, type MediaPlacement, type MediaSchedule, type MediaScheduleInput, type Playlist,
} from '@hle/shared';
import { errorMessage } from '../../api/client';
import { useDeviceFacets, useHotelOptions } from '../../hooks/fleetQueries';
import { useMediaMutations } from '../../hooks/mediaQueries';
import { PLACEMENT_HELP, PLACEMENT_LABELS, WEEKDAY_ORDER } from '../../utils/media';

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const time = z.string().regex(TIME_OF_DAY_PATTERN, 'Use a time such as 08:00');
const date = z.string().refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use a date');
const whole = (min: number, max: number) => z.string().regex(/^\d+$/, 'Use a whole number').refine((v) => Number(v) >= min && Number(v) <= max, `Use ${min} to ${max}`);

const schema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(120),
  hotelId: z.string().min(1, 'Choose a hotel'),
  playlistId: z.string().min(1, 'Choose a playlist'),
  placement: z.enum(MEDIA_PLACEMENTS),
  tags: z.array(z.string().regex(DEVICE_TAG_PATTERN, 'Tags use lower-case letters, digits and dashes')).max(20),
  startDate: date,
  endDate: date,
  daysOfWeek: z.array(z.number()).min(1, 'Pick at least one day'),
  allDay: z.boolean(),
  startTime: time,
  endTime: time,
  idleMinutes: whole(IDLE_MINUTES.min, IDLE_MINUTES.max),
  priority: whole(0, 100),
  enabled: z.boolean(),
}).refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, { path: ['endDate'], message: 'Ends before it starts' });
type Values = z.infer<typeof schema>;

const toValues = (s: MediaSchedule | null, hotelId: string): Values => ({
  name: s?.name ?? '',
  hotelId: s?.hotelId ?? hotelId,
  playlistId: s?.playlistId ?? '',
  placement: s?.placement ?? 'signage',
  tags: s?.tags ?? [],
  startDate: s?.startDate ?? '',
  endDate: s?.endDate ?? '',
  daysOfWeek: s?.daysOfWeek ?? [0, 1, 2, 3, 4, 5, 6],
  allDay: s ? s.startTime === s.endTime : false,
  startTime: s?.startTime ?? '08:00',
  endTime: s?.endTime ?? '22:00',
  idleMinutes: String(s?.idleMinutes ?? IDLE_MINUTES.default),
  priority: String(s?.priority ?? 0),
  enabled: s?.enabled ?? true,
});

interface Props {
  open: boolean;
  schedule: MediaSchedule | null;
  playlists: Playlist[];
  /** Hotel picked in the page filter, preselected for a new schedule. */
  hotelId: string;
  onClose: () => void;
}

export function ScheduleDialog({ open, schedule, playlists, hotelId, onClose }: Props) {
  const { createSchedule, updateSchedule } = useMediaMutations();
  const hotels = useHotelOptions(open);
  const facets = useDeviceFacets();
  const [error, setError] = useState<string | null>(null);
  const { control, handleSubmit, reset, watch, formState: { errors } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(schedule, hotelId) });
  useEffect(() => {
    if (!open) return;
    setError(null);
    reset(toValues(schedule, hotelId));
  }, [open, schedule, hotelId, reset]);
  const busy = createSchedule.isPending || updateSchedule.isPending;
  const placement = watch('placement');
  const allDay = watch('allDay');
  const hotelOptions = hotels.data?.data ?? [];

  const submit = handleSubmit(async (v) => {
    setError(null);
    const body: MediaScheduleInput = {
      name: v.name, hotelId: v.hotelId, playlistId: v.playlistId, placement: v.placement, tags: v.tags,
      startDate: v.startDate || null, endDate: v.endDate || null, daysOfWeek: [...v.daysOfWeek].sort(),
      startTime: v.allDay ? '00:00' : v.startTime, endTime: v.allDay ? '00:00' : v.endTime,
      idleMinutes: Number(v.idleMinutes), priority: Number(v.priority), enabled: v.enabled,
    };
    try {
      if (schedule) await updateSchedule.mutateAsync({ id: schedule.id, body });
      else await createSchedule.mutateAsync(body);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  });

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <DialogTitle>{schedule ? `Edit ${schedule.name}` : 'New schedule'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <Controller name="name" control={control} render={({ field }) => (
              <TextField {...field} label="Name" required autoFocus={!schedule} error={!!errors.name} helperText={errors.name?.message} placeholder="Lobby welcome loop" slotProps={{ htmlInput: { maxLength: 120 } }} />
            )} />
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
              <Controller name="hotelId" control={control} render={({ field }) => (
                <TextField {...field} select label="Hotel" required error={!!errors.hotelId} helperText={errors.hotelId?.message}>
                  {schedule && !hotelOptions.some((h) => h.id === schedule.hotelId) && <MenuItem value={schedule.hotelId}>{schedule.hotelName}</MenuItem>}
                  {hotelOptions.map((h) => <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>)}
                </TextField>
              )} />
              <Controller name="playlistId" control={control} render={({ field }) => (
                <TextField {...field} select label="Playlist" required error={!!errors.playlistId} helperText={errors.playlistId?.message ?? (playlists.length ? undefined : 'Create a playlist first')}>
                  {playlists.map((p) => <MenuItem key={p.id} value={p.id}>{p.name} ({p.items.length})</MenuItem>)}
                </TextField>
              )} />
            </Box>
            <Controller name="placement" control={control} render={({ field }) => (
              <Box>
                <FormLabel id="placement-label">Show as</FormLabel>
                <ToggleButtonGroup exclusive size="small" value={field.value} onChange={(_e, v: MediaPlacement | null) => v && field.onChange(v)} aria-labelledby="placement-label" sx={{ display: 'flex', mt: 0.5 }}>
                  {MEDIA_PLACEMENTS.map((p) => <ToggleButton key={p} value={p} sx={{ flex: 1 }}>{PLACEMENT_LABELS[p]}</ToggleButton>)}
                </ToggleButtonGroup>
                <FormHelperText>{PLACEMENT_HELP[field.value]}</FormHelperText>
              </Box>
            )} />
            {placement === 'screensaver' && (
              <Controller name="idleMinutes" control={control} render={({ field }) => (
                <TextField {...field} label="Start after the TV is idle for (minutes)" error={!!errors.idleMinutes} helperText={errors.idleMinutes?.message} slotProps={{ htmlInput: { inputMode: 'numeric' } }} />
              )} />
            )}
            <Controller name="tags" control={control} render={({ field }) => (
              <Autocomplete
                multiple
                freeSolo
                options={(facets.data?.tags ?? []).map((t) => t.value)}
                value={field.value}
                onChange={(_e, v) => field.onChange(v.map((t) => t.trim().toLowerCase()).filter(Boolean))}
                renderValue={(value, getItemProps) => value.map((t, index) => <Chip size="small" label={t} {...getItemProps({ index })} key={t} />)}
                renderInput={(p) => (
                  <TextField {...p} label="Only TVs tagged" error={!!errors.tags} helperText={errors.tags ? 'Tags use lower-case letters, digits and dashes' : 'Leave empty for every TV of the hotel, for example lobby or spa'} />
                )}
              />
            )} />
            <Controller name="daysOfWeek" control={control} render={({ field }) => (
              <Box>
                <FormLabel id="days-label">Days</FormLabel>
                <ToggleButtonGroup size="small" value={field.value} onChange={(_e, v: number[]) => field.onChange(v)} aria-labelledby="days-label" sx={{ display: 'flex', mt: 0.5 }}>
                  {WEEKDAY_ORDER.map((d) => <ToggleButton key={d} value={d} sx={{ flex: 1, px: 0 }}>{DAY_SHORT[d]}</ToggleButton>)}
                </ToggleButtonGroup>
                {errors.daysOfWeek && <FormHelperText error>{errors.daysOfWeek.message}</FormHelperText>}
              </Box>
            )} />
            <Controller name="allDay" control={control} render={({ field }) => (
              <FormControlLabel control={<Switch checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />} label="All day" />
            )} />
            {!allDay && (
              <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: '1fr 1fr' }}>
                <Controller name="startTime" control={control} render={({ field }) => (
                  <TextField {...field} type="time" label="From" error={!!errors.startTime} helperText={errors.startTime?.message ?? 'Hotel time'} slotProps={{ inputLabel: { shrink: true } }} />
                )} />
                <Controller name="endTime" control={control} render={({ field }) => (
                  <TextField {...field} type="time" label="Until" error={!!errors.endTime} helperText={errors.endTime?.message ?? 'Earlier than From runs past midnight'} slotProps={{ inputLabel: { shrink: true } }} />
                )} />
              </Box>
            )}
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: '1fr 1fr' }}>
              <Controller name="startDate" control={control} render={({ field }) => (
                <TextField {...field} type="date" label="First day" error={!!errors.startDate} helperText={errors.startDate?.message ?? 'Empty starts now'} slotProps={{ inputLabel: { shrink: true } }} />
              )} />
              <Controller name="endDate" control={control} render={({ field }) => (
                <TextField {...field} type="date" label="Last day" error={!!errors.endDate} helperText={errors.endDate?.message ?? 'Empty runs until stopped'} slotProps={{ inputLabel: { shrink: true } }} />
              )} />
            </Box>
            <Controller name="priority" control={control} render={({ field }) => (
              <TextField {...field} label="Priority" error={!!errors.priority} helperText={errors.priority?.message ?? 'When schedules overlap on a TV, the highest priority plays (0 to 100)'} slotProps={{ htmlInput: { inputMode: 'numeric' } }} />
            )} />
            <Controller name="enabled" control={control} render={({ field }) => (
              <FormControlLabel control={<Switch checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />} label="Turned on" />
            )} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" variant="contained" loading={busy}>{schedule ? 'Save' : 'Create schedule'}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
