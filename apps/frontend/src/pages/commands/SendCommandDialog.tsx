import { useEffect, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  ListItemText,
  MenuItem,
  Slider,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import {
  ANDROID_PACKAGE_PATTERN,
  COMMAND_INFO,
  COMMAND_TTL_DEFAULT_MINUTES,
  COMMAND_TYPES,
  type CommandBatch,
  type CommandType,
  type CreateCommandRequest,
} from '@hle/shared';
import { errorMessage } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useCommandMutations } from '../../hooks/commandQueries';
import { useDeviceFacets, useHotelOptions } from '../../hooks/fleetQueries';

/** Who the command goes to: picked TVs, or a hotel (optionally one tag) chosen in the dialog. */
export type SendTarget = { deviceIds: string[]; label: string } | { hotelId?: string };

const TTL_OPTIONS = [
  { minutes: 5, label: '5 minutes' },
  { minutes: 15, label: '15 minutes' },
  { minutes: 60, label: '1 hour' },
  { minutes: 240, label: '4 hours' },
  { minutes: 1440, label: '24 hours' },
];

const PACKAGE_TYPES: CommandType[] = ['launch_app', 'clear_app_data'];

const schema = z
  .object({
    type: z.enum(COMMAND_TYPES),
    level: z.number().int().min(0).max(100),
    packageName: z.string().trim(),
    hotelId: z.string(),
    tag: z.string(),
    onlineOnly: z.boolean(),
    ttlMinutes: z.number(),
  })
  .superRefine((v, ctx) => {
    if (PACKAGE_TYPES.includes(v.type) && !ANDROID_PACKAGE_PATTERN.test(v.packageName)) {
      ctx.addIssue({ code: 'custom', path: ['packageName'], message: 'Enter a package name such as com.netflix.ninja' });
    }
  });
type Values = z.infer<typeof schema>;

function payloadFor(v: Values): Record<string, unknown> {
  if (v.type === 'set_volume') return { level: v.level };
  if (PACKAGE_TYPES.includes(v.type)) return { packageName: v.packageName.trim() };
  return {};
}

interface Props {
  open: boolean;
  target: SendTarget;
  initialType?: CommandType;
  onClose: () => void;
  onSent: (batch: CommandBatch) => void;
}

export function SendCommandDialog({ open, target, initialType = 'reload_config', onClose, onSent }: Props) {
  const { can } = useAuth();
  const { send } = useCommandMutations();
  const [error, setError] = useState<string | null>(null);
  const picked = 'deviceIds' in target;
  const fixedHotel = !picked ? target.hotelId : undefined;
  const hotels = useHotelOptions(open && !picked && !fixedHotel);
  const { control, handleSubmit, reset, setError: setFieldError, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { type: initialType, level: 25, packageName: '', hotelId: fixedHotel ?? '', tag: '', onlineOnly: false, ttlMinutes: COMMAND_TTL_DEFAULT_MINUTES },
  });
  const [type, hotelId] = useWatch({ control, name: ['type', 'hotelId'] });
  const facets = useDeviceFacets(!picked && hotelId ? hotelId : undefined);

  useEffect(() => {
    if (!open) return;
    setError(null);
    reset({ type: initialType, level: 25, packageName: '', hotelId: fixedHotel ?? '', tag: '', onlineOnly: false, ttlMinutes: COMMAND_TTL_DEFAULT_MINUTES });
  }, [open, initialType, fixedHotel, reset]);

  const info = COMMAND_INFO[type];
  const allowed = COMMAND_TYPES.filter((t) => !COMMAND_INFO[t].privileged || can('devices.command.privileged'));

  const submit = handleSubmit(async (v) => {
    setError(null);
    if (!picked && !v.hotelId) {
      setFieldError('hotelId', { message: 'Choose a hotel' });
      return;
    }
    const body: CreateCommandRequest = {
      type: v.type,
      payload: payloadFor(v),
      target: picked ? { deviceIds: target.deviceIds } : { hotelId: v.hotelId, tag: v.tag || undefined, onlineOnly: v.onlineOnly || undefined },
      ttlMinutes: v.ttlMinutes,
    };
    try {
      onSent(await send.mutateAsync(body));
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  });

  return (
    <Dialog open={open} onClose={send.isPending ? undefined : onClose} maxWidth="sm" fullWidth>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <DialogTitle>Send command</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <Controller name="type" control={control} render={({ field }) => (
              <TextField {...field} select label="Command" slotProps={{ select: { renderValue: (v) => COMMAND_INFO[v as CommandType].label } }}>
                {allowed.map((t) => (
                  <MenuItem key={t} value={t}>
                    <ListItemText primary={COMMAND_INFO[t].label} secondary={COMMAND_INFO[t].description} />
                  </MenuItem>
                ))}
              </TextField>
            )} />
            {type === 'set_volume' && (
              <Controller name="level" control={control} render={({ field }) => (
                <Box>
                  <Typography variant="body2" id="volume-label" sx={{ mb: 0.5 }}>Volume: {field.value}%</Typography>
                  <Slider value={field.value} onChange={(_e, v) => field.onChange(v as number)} min={0} max={100} step={5} aria-labelledby="volume-label" valueLabelDisplay="auto" />
                </Box>
              )} />
            )}
            {PACKAGE_TYPES.includes(type) && (
              <Controller name="packageName" control={control} render={({ field }) => (
                <TextField {...field} label="App package name" required error={!!errors.packageName} helperText={errors.packageName?.message ?? 'For example com.netflix.ninja or com.google.android.youtube.tv'} slotProps={{ htmlInput: { maxLength: 200, spellCheck: false } }} />
              )} />
            )}
            {info.requires && (
              <Alert severity="info">
                {info.requires === 'device_owner'
                  ? 'Only works on TVs where the launcher is provisioned as device owner. Other TVs report the command as failed.'
                  : 'Only works on TVs where the launcher is a device admin or device owner.'}
              </Alert>
            )}
            {(type === 'reboot' || type === 'clear_app_data') && (
              <Alert severity="warning">{type === 'reboot' ? 'Guests watching TV will be interrupted while it restarts.' : 'The app loses all its data, including any accounts guests signed in to.'}</Alert>
            )}

            {picked ? (
              <Typography variant="body2">Sending to <strong>{target.label}</strong>.</Typography>
            ) : (
              <>
                {!fixedHotel && (
                  <Controller name="hotelId" control={control} render={({ field }) => (
                    <TextField {...field} select label="Hotel" required error={!!errors.hotelId} helperText={errors.hotelId?.message}>
                      {hotels.data?.data.map((h) => <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>)}
                    </TextField>
                  )} />
                )}
                <Controller name="tag" control={control} render={({ field }) => (
                  <TextField {...field} select label="TVs" disabled={!hotelId} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }} helperText="Send to every TV in the hotel, or only TVs with a tag">
                    <MenuItem value="">All TVs in the hotel</MenuItem>
                    {facets.data?.tags.map((t) => <MenuItem key={t.value} value={t.value}>Tag {t.value} ({t.count})</MenuItem>)}
                  </TextField>
                )} />
                <Controller name="onlineOnly" control={control} render={({ field }) => (
                  <FormControlLabel control={<Switch checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />} label="Only TVs that are online now" />
                )} />
              </>
            )}
            <Controller name="ttlMinutes" control={control} render={({ field }) => (
              <TextField {...field} select label="Offline TVs get it if they reconnect within" onChange={(e) => field.onChange(Number(e.target.value))}>
                {TTL_OPTIONS.map((o) => <MenuItem key={o.minutes} value={o.minutes}>{o.label}</MenuItem>)}
              </TextField>
            )} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={send.isPending}>Cancel</Button>
          <Button type="submit" variant="contained" color={type === 'reboot' || type === 'clear_app_data' ? 'error' : 'primary'} loading={send.isPending}>Send</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
