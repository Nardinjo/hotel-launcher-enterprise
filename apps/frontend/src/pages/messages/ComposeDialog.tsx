import { useEffect, useMemo, useState } from 'react';
import { Controller, FormProvider, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Alert, Autocomplete, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, FormHelperText, Grid, MenuItem,
  Radio, RadioGroup, Stack, TextField, Typography,
} from '@mui/material';
import { MESSAGE_AUDIENCES, MESSAGE_EXPIRY_MINUTES, type MessageAudience, type MessageInput, type MessageKind, type MessageTemplate } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { useHotelOptions, useRoomList } from '../../hooks/fleetQueries';
import { useMessageMutations, useMessageTemplates } from '../../hooks/messageQueries';
import { AUDIENCE_HELP, AUDIENCE_LABELS, EXPIRY_CHOICES, fromLocalInput, hotelTime, toLocalInput } from '../../utils/messages';
import { MessagePreview } from './MessagePreview';
import { MessageTextFields } from './MessageTextFields';
import { contentFields, toContent, toContentValues, type ContentValues } from './messageForm';
import { RoomPicker, type PickedRoom } from './RoomPicker';

const schema = z
  .object({
    ...contentFields,
    hotelId: z.string().min(1, 'Choose a hotel'),
    audience: z.enum(MESSAGE_AUDIENCES),
    rooms: z.array(z.object({ id: z.string(), number: z.string() })),
    floors: z.array(z.string().trim().min(1)),
    when: z.enum(['now', 'later']),
    sendAt: z.string(),
    expiresInMinutes: z.string(),
  })
  .refine((v) => v.audience !== 'rooms' || v.rooms.length > 0, { path: ['rooms'], message: 'Choose at least one room' })
  .refine((v) => v.audience !== 'floors' || v.floors.length > 0, { path: ['floors'], message: 'Choose at least one floor' })
  .refine((v) => v.when === 'now' || (fromLocalInput(v.sendAt) !== null && Date.parse(fromLocalInput(v.sendAt)!) > Date.now()), { path: ['sendAt'], message: 'Choose a time in the future' });
type Values = z.infer<typeof schema> & ContentValues;

export interface ComposeStart {
  hotelId?: string;
  room?: PickedRoom;
  kind?: MessageKind;
  template?: MessageTemplate;
}

const defaults = (start: ComposeStart): Values => {
  const kind = start.template?.kind ?? start.kind ?? 'message';
  return {
    ...toContentValues(start.template ?? null, kind),
    hotelId: start.hotelId ?? '',
    audience: start.room ? 'rooms' : 'all',
    rooms: start.room ? [start.room] : [],
    floors: [],
    when: 'now',
    sendAt: toLocalInput(new Date(Date.now() + 3_600_000)),
    expiresInMinutes: String(kind === 'emergency' ? MESSAGE_EXPIRY_MINUTES.emergency : MESSAGE_EXPIRY_MINUTES.message),
  };
};

export function ComposeDialog({ open, start, onClose, onSent }: { open: boolean; start: ComposeStart; onClose: () => void; onSent: (id: string) => void }) {
  const { send } = useMessageMutations();
  const hotels = useHotelOptions(open);
  const templates = useMessageTemplates(open);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: defaults(start) });
  const { control, handleSubmit, reset, watch, setValue, formState: { errors } } = form;
  useEffect(() => {
    if (!open) return;
    setError(null);
    reset(defaults(start));
  }, [open, start, reset]);

  const values = watch();
  const emergency = values.kind === 'emergency';
  const hotel = (hotels.data?.data ?? []).find((h) => h.id === values.hotelId);
  const floorRooms = useRoomList(values.hotelId, { page: 1, pageSize: 200, sort: 'floor', order: 'asc' }, open && values.audience === 'floors');
  const floorOptions = useMemo(() => [...new Set((floorRooms.data?.data ?? []).map((r) => r.floor).filter(Boolean))], [floorRooms.data]);
  const languages = hotel ? hotel.guestLanguages.filter((l) => l !== hotel.defaultLanguage) : [];
  const usable = (templates.data ?? []).filter((t) => t.kind === values.kind);
  const sendAtIso = values.when === 'later' ? fromLocalInput(values.sendAt) : null;

  const submit = handleSubmit(async (v) => {
    setError(null);
    const body: MessageInput = {
      ...toContent(v),
      hotelId: v.hotelId,
      audience: v.kind === 'emergency' ? 'all' : v.audience,
      roomIds: v.audience === 'rooms' ? v.rooms.map((r) => r.id) : [],
      floors: v.audience === 'floors' ? v.floors : [],
      sendAt: v.when === 'later' ? fromLocalInput(v.sendAt) : null,
      expiresInMinutes: Number(v.expiresInMinutes),
    };
    try {
      const sent = await send.mutateAsync(body);
      onClose();
      onSent(sent.id);
    } catch (err) {
      setError(errorMessage(err));
    }
  });

  return (
    <Dialog open={open} onClose={send.isPending ? undefined : onClose} maxWidth="lg" fullWidth>
      <FormProvider {...form}>
        <form onSubmit={(e) => void submit(e)} noValidate>
          <DialogTitle>{emergency ? 'Emergency broadcast' : 'New message'}</DialogTitle>
          <DialogContent>
            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
            {emergency && (
              <Alert severity="error" variant="outlined" sx={{ mb: 2 }}>
                Every TV of the hotel shows this over the whole screen with an alarm tone, over any app on device-owner TVs. Guests can acknowledge it but not close it until you end it or it expires.
              </Alert>
            )}
            <Grid container spacing={3}>
              <Grid size={{ xs: 12, md: 7 }}>
                <Stack spacing={2} sx={{ pt: 1 }}>
                  <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
                    <Controller name="hotelId" control={control} render={({ field }) => (
                      <TextField
                        {...field}
                        select
                        label="Hotel"
                        required
                        error={!!errors.hotelId}
                        helperText={errors.hotelId?.message}
                        onChange={(e) => { field.onChange(e.target.value); setValue('rooms', []); setValue('floors', []); }}
                      >
                        {(hotels.data?.data ?? []).map((h) => <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>)}
                      </TextField>
                    )} />
                    <TextField
                      select
                      label="Start from a template"
                      value=""
                      disabled={!usable.length}
                      helperText={usable.length ? undefined : 'No saved templates'}
                      onChange={(e) => {
                        const t = usable.find((x) => x.id === e.target.value);
                        if (!t) return;
                        const c = toContentValues(t);
                        setValue('title', c.title, { shouldValidate: true });
                        setValue('body', c.body, { shouldValidate: true });
                        setValue('translations', c.translations);
                      }}
                    >
                      {usable.map((t) => <MenuItem key={t.id} value={t.id}>{t.name}</MenuItem>)}
                    </TextField>
                  </Box>

                  {!emergency && (
                    <Controller name="audience" control={control} render={({ field }) => (
                      <Box>
                        <Typography variant="subtitle2">Send to</Typography>
                        <RadioGroup row value={field.value} onChange={(e) => field.onChange(e.target.value as MessageAudience)}>
                          {MESSAGE_AUDIENCES.map((a) => <FormControlLabel key={a} value={a} control={<Radio size="small" />} label={AUDIENCE_LABELS[a]} />)}
                        </RadioGroup>
                        <FormHelperText sx={{ mt: 0 }}>{AUDIENCE_HELP[field.value]}</FormHelperText>
                      </Box>
                    )} />
                  )}
                  {!emergency && values.audience === 'rooms' && (
                    values.hotelId ? (
                      <Controller name="rooms" control={control} render={({ field }) => (
                        <RoomPicker hotelId={values.hotelId} value={field.value} onChange={field.onChange} error={!!errors.rooms} helperText={errors.rooms?.message} />
                      )} />
                    ) : <Typography variant="body2" color="text.secondary">Choose a hotel to pick its rooms.</Typography>
                  )}
                  {!emergency && values.audience === 'floors' && (
                    <Controller name="floors" control={control} render={({ field }) => (
                      <Autocomplete
                        multiple
                        freeSolo
                        options={floorOptions}
                        value={field.value}
                        onChange={(_e, v) => field.onChange(v.map((f) => f.trim()).filter(Boolean))}
                        renderValue={(v, getItemProps) => v.map((f, index) => <Chip size="small" label={`Floor ${f}`} {...getItemProps({ index })} key={f} />)}
                        renderInput={(p) => <TextField {...p} label="Floors" error={!!errors.floors} helperText={errors.floors?.message} />}
                      />
                    )} />
                  )}

                  <MessageTextFields languages={languages} />

                  <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, alignItems: 'start' }}>
                    <Controller name="when" control={control} render={({ field }) => (
                      <Box>
                        <Typography variant="subtitle2">When</Typography>
                        <RadioGroup row value={field.value} onChange={(e) => field.onChange(e.target.value)}>
                          <FormControlLabel value="now" control={<Radio size="small" />} label="Now" />
                          <FormControlLabel value="later" control={<Radio size="small" />} label="Later" />
                        </RadioGroup>
                      </Box>
                    )} />
                    <Controller name="expiresInMinutes" control={control} render={({ field }) => (
                      <TextField {...field} select label="Keep on TVs for">
                        {EXPIRY_CHOICES.map((c) => <MenuItem key={c.minutes} value={String(c.minutes)}>{c.label}</MenuItem>)}
                      </TextField>
                    )} />
                  </Box>
                  {values.when === 'later' && (
                    <Controller name="sendAt" control={control} render={({ field }) => (
                      <TextField
                        {...field}
                        type="datetime-local"
                        label="Send at (your time)"
                        error={!!errors.sendAt}
                        helperText={errors.sendAt?.message ?? (sendAtIso && hotel ? `${hotelTime(sendAtIso, hotel.timezone)} at ${hotel.name}` : undefined)}
                        slotProps={{ inputLabel: { shrink: true } }}
                      />
                    )} />
                  )}
                </Stack>
              </Grid>
              <Grid size={{ xs: 12, md: 5 }}>
                <Typography variant="subtitle2" sx={{ mt: 1, mb: 1 }}>On the TV</Typography>
                <MessagePreview content={toContent(values)} />
              </Grid>
            </Grid>
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose} disabled={send.isPending}>Cancel</Button>
            <Button type="submit" variant="contained" color={emergency ? 'error' : 'primary'} loading={send.isPending}>
              {values.when === 'later' ? 'Schedule' : emergency ? 'Send emergency broadcast' : 'Send now'}
            </Button>
          </DialogActions>
        </form>
      </FormProvider>
    </Dialog>
  );
}
