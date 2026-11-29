import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  InputAdornment,
  MenuItem,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined';
import { ALERT_SEVERITIES, type NotificationChannel, type NotificationChannelInput } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useHotelOptions } from '../../hooks/fleetQueries';
import { useMonitoringMutations, useNotificationSettings } from '../../hooks/monitoringQueries';

const email = z.email();
const schema = z
  .object({
    name: z.string().trim().min(1, 'Enter a name').max(120),
    kind: z.enum(['webhook', 'email']),
    url: z.string().trim(),
    emails: z.array(z.string()),
    minSeverity: z.enum(ALERT_SEVERITIES),
    hotelIds: z.array(z.string()),
    notifyResolved: z.boolean(),
    enabled: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'webhook' && !/^https?:\/\/\S+$/i.test(v.url)) ctx.addIssue({ code: 'custom', path: ['url'], message: 'Enter an http:// or https:// URL' });
    if (v.kind === 'email') {
      if (!v.emails.length) ctx.addIssue({ code: 'custom', path: ['emails'], message: 'Enter at least one address' });
      const bad = v.emails.find((e) => !email.safeParse(e).success);
      if (bad) ctx.addIssue({ code: 'custom', path: ['emails'], message: `${bad} is not an email address` });
    }
  });
type Values = z.infer<typeof schema>;

const SEVERITY_TEXT = { info: 'All alerts', warning: 'Warnings and critical', critical: 'Critical only' } as const;

const toValues = (c: NotificationChannel | null): Values => ({
  name: c?.name ?? '',
  kind: c?.kind ?? 'webhook',
  url: c?.url ?? '',
  emails: c?.emails ?? [],
  minSeverity: c?.minSeverity ?? 'warning',
  hotelIds: c?.hotels.map((h) => h.id) ?? [],
  notifyResolved: c?.notifyResolved ?? true,
  enabled: c?.enabled ?? true,
});

interface Props {
  open: boolean;
  channel: NotificationChannel | null;
  onClose: () => void;
}

export function ChannelDialog({ open, channel, onClose }: Props) {
  const { user } = useAuth();
  const settings = useNotificationSettings();
  const hotels = useHotelOptions(open);
  const { createChannel, updateChannel, rotateSecret } = useMonitoringMutations();
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const { control, handleSubmit, reset, watch, formState: { errors } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(channel) });
  useEffect(() => {
    if (!open) return;
    setError(null);
    setSecret(channel?.secret ?? null);
    reset(toValues(channel));
  }, [open, channel, reset]);
  const kind = watch('kind');
  const busy = createChannel.isPending || updateChannel.isPending;
  const hotelOptions = hotels.data?.data ?? [];
  const nameOf = (id: string) => hotelOptions.find((h) => h.id === id)?.name ?? channel?.hotels.find((h) => h.id === id)?.name ?? id;
  const emailReady = settings.data?.emailConfigured ?? false;

  const submit = handleSubmit(async (v) => {
    setError(null);
    const body: NotificationChannelInput = {
      name: v.name, kind: v.kind, url: v.kind === 'webhook' ? v.url : null, emails: v.kind === 'email' ? v.emails : [],
      minSeverity: v.minSeverity, hotelIds: v.hotelIds, notifyResolved: v.notifyResolved, enabled: v.enabled,
    };
    try {
      if (channel) await updateChannel.mutateAsync({ id: channel.id, body });
      else await createChannel.mutateAsync(body);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  });

  const rotate = async () => {
    if (!channel) return;
    setError(null);
    try {
      setSecret((await rotateSecret.mutateAsync(channel.id)).secret);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <DialogTitle>{channel ? 'Edit notification channel' : 'New notification channel'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <Controller name="name" control={control} render={({ field }) => (
              <TextField {...field} label="Name" required error={!!errors.name} helperText={errors.name?.message ?? 'For example: Night shift chat, IT on-call'} />
            )} />
            <Controller name="kind" control={control} render={({ field }) => (
              <Box>
                <ToggleButtonGroup exclusive size="small" value={field.value} onChange={(_e, v: Values['kind'] | null) => v && field.onChange(v)} disabled={!!channel} aria-label="Kind">
                  <ToggleButton value="webhook">Webhook</ToggleButton>
                  <ToggleButton value="email" disabled={!!channel || !emailReady}>Email</ToggleButton>
                </ToggleButtonGroup>
                {!emailReady && !channel && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                    Email needs an SMTP server in the server settings (SMTP_URL).
                  </Typography>
                )}
              </Box>
            )} />
            {kind === 'webhook' ? (
              <>
                <Controller name="url" control={control} render={({ field }) => (
                  <TextField
                    {...field}
                    label="Webhook URL"
                    required
                    error={!!errors.url}
                    helperText={errors.url?.message ?? 'Receives a JSON POST per alert. Chat tools with incoming webhooks show its "text".'}
                  />
                )} />
                {channel && secret && (
                  <TextField
                    label="Signing key"
                    value={secret}
                    helperText="Each request carries X-HLE-Signature: sha256=HMAC of the body with this key."
                    slotProps={{
                      htmlInput: { readOnly: true, style: { fontFamily: 'monospace' } },
                      input: {
                        endAdornment: (
                          <InputAdornment position="end">
                            <Tooltip title="Copy"><IconButton aria-label="Copy signing key" onClick={() => void navigator.clipboard?.writeText(secret)}><ContentCopyOutlined fontSize="small" /></IconButton></Tooltip>
                            <Button size="small" onClick={() => void rotate()} loading={rotateSecret.isPending}>New key</Button>
                          </InputAdornment>
                        ),
                      },
                    }}
                  />
                )}
              </>
            ) : (
              <Controller name="emails" control={control} render={({ field }) => (
                <Autocomplete
                  multiple
                  freeSolo
                  options={[] as string[]}
                  value={field.value}
                  onChange={(_e, v) => field.onChange(v.map((x) => x.trim()).filter(Boolean))}
                  renderValue={(value, getItemProps) => value.map((x, index) => <Chip size="small" label={x} {...getItemProps({ index })} key={x} />)}
                  renderInput={(p) => <TextField {...p} label="Recipients" required error={!!errors.emails} helperText={errors.emails?.message ?? 'Press Enter after each address'} />}
                />
              )} />
            )}
            <Controller name="minSeverity" control={control} render={({ field }) => (
              <TextField {...field} select label="Send">
                {ALERT_SEVERITIES.map((s) => <MenuItem key={s} value={s}>{SEVERITY_TEXT[s]}</MenuItem>)}
              </TextField>
            )} />
            <Controller name="hotelIds" control={control} render={({ field }) => (
              <Autocomplete
                multiple
                disableCloseOnSelect
                options={hotelOptions.map((h) => h.id)}
                getOptionLabel={nameOf}
                value={field.value}
                onChange={(_e, v) => field.onChange(v)}
                renderValue={(value, getItemProps) => value.map((id, index) => <Chip size="small" label={nameOf(id)} {...getItemProps({ index })} key={id} />)}
                renderInput={(p) => (
                  <TextField
                    {...p}
                    label="Hotels"
                    error={!!errors.hotelIds}
                    helperText={errors.hotelIds?.message ?? (user?.allHotels ? 'Leave empty for every hotel, including TVs without one' : 'Choose your hotels')}
                  />
                )}
              />
            )} />
            <Controller name="notifyResolved" control={control} render={({ field }) => (
              <FormControlLabel control={<Switch checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />} label="Also send when an alert is resolved" />
            )} />
            <Controller name="enabled" control={control} render={({ field }) => (
              <FormControlLabel control={<Switch checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />} label="Enabled" />
            )} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" variant="contained" loading={busy}>{channel ? 'Save' : 'Add channel'}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
