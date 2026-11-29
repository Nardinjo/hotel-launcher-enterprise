import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, Switch, TextField } from '@mui/material';
import { CHANNEL_NUMBER_MAX, STREAM_URL_PATTERN, type Channel, type ChannelInput } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { useIptvMutations } from '../../hooks/iptvQueries';

const schema = z.object({
  number: z.string().trim().regex(/^\d+$/, 'Use a whole number').refine((v) => Number(v) >= 1 && Number(v) <= CHANNEL_NUMBER_MAX, `Use 1 to ${CHANNEL_NUMBER_MAX}`),
  name: z.string().trim().min(1, 'Enter a channel name').max(120),
  streamUrl: z.string().trim().max(2048).regex(STREAM_URL_PATTERN, 'Use an http(s), udp, rtp, rtsp or rtmp address'),
  logoUrl: z.string().trim().max(2048).refine((v) => v === '' || /^https?:\/\/\S+$/i.test(v), 'Use an http(s) address'),
  category: z.string().trim().max(64),
  language: z.string().trim().refine((v) => v === '' || /^[a-zA-Z]{2}$/.test(v), 'Two letters, like en'),
  epgId: z.string().trim().max(255),
  enabled: z.boolean(),
});
type Values = z.infer<typeof schema>;

const toValues = (c: Channel | null, nextNumber: number): Values => ({
  number: String(c?.number ?? nextNumber),
  name: c?.name ?? '',
  streamUrl: c?.streamUrl ?? '',
  logoUrl: c?.logoUrl ?? '',
  category: c?.category ?? '',
  language: c?.language ?? '',
  epgId: c?.epgId ?? '',
  enabled: c?.enabled ?? true,
});

interface Props {
  open: boolean;
  lineupId: string;
  /** The channel to edit, or null to add one. */
  channel: Channel | null;
  /** Suggested number for a new channel. */
  nextNumber: number;
  onClose: () => void;
}

export function ChannelDialog({ open, lineupId, channel, nextNumber, onClose }: Props) {
  const { addChannel, updateChannel } = useIptvMutations();
  const [error, setError] = useState<string | null>(null);
  const { control, handleSubmit, reset, formState: { errors } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(channel, nextNumber) });
  useEffect(() => {
    if (!open) return;
    setError(null);
    reset(toValues(channel, nextNumber));
  }, [open, channel, nextNumber, reset]);
  const busy = addChannel.isPending || updateChannel.isPending;

  const submit = handleSubmit(async (v) => {
    setError(null);
    const body: ChannelInput = {
      number: Number(v.number), name: v.name, streamUrl: v.streamUrl, logoUrl: v.logoUrl || null, category: v.category,
      language: v.language.toLowerCase() || null, epgId: v.epgId || null, enabled: v.enabled,
    };
    try {
      if (channel) await updateChannel.mutateAsync({ id: lineupId, channelId: channel.id, body });
      else await addChannel.mutateAsync({ id: lineupId, body });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  });

  const text = (name: Exclude<keyof Values, 'enabled'>, label: string, extra: Record<string, unknown> = {}) => (
    <Controller name={name} control={control} render={({ field }) => (
      <TextField {...field} label={label} error={!!errors[name]} helperText={errors[name]?.message ?? (extra.helperText as string | undefined)} {...extra} />
    )} />
  );

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <DialogTitle>{channel ? `Edit ${channel.name}` : 'Add channel'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: '120px 1fr' }}>
              {text('number', 'Number', { required: true, slotProps: { htmlInput: { inputMode: 'numeric' } } })}
              {text('name', 'Name', { required: true, autoFocus: !channel, slotProps: { htmlInput: { maxLength: 120 } } })}
            </Box>
            {text('streamUrl', 'Stream address', { required: true, placeholder: 'https://… .m3u8 or udp://@239.0.0.1:1234', helperText: 'HLS, DASH, MPEG-TS over HTTP, multicast (udp/rtp), RTSP or RTMP' })}
            {text('logoUrl', 'Logo address', { placeholder: 'https://…/logo.png' })}
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '2fr 1fr' } }}>
              {text('category', 'Category', { placeholder: 'News, Sport, Movies…', slotProps: { htmlInput: { maxLength: 64 } } })}
              {text('language', 'Language', { placeholder: 'en', slotProps: { htmlInput: { maxLength: 2 } } })}
            </Box>
            {text('epgId', 'Guide id', { helperText: 'The channel id in your XMLTV guide (tvg-id), so the TV can show what is on' })}
            <Controller name="enabled" control={control} render={({ field }) => (
              <FormControlLabel control={<Switch checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />} label="Shown on TVs" />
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
