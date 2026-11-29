import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Autocomplete, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Stack, Switch, TextField, Typography } from '@mui/material';
import { DEVICE_TAG_PATTERN, OTA_ROLLOUT_STAGES, TIME_OF_DAY_PATTERN, type LauncherBuild, type OtaCampaign, type OtaCampaignInput } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { useDeviceFacets, useHotelOptions } from '../../hooks/fleetQueries';
import { useOtaMutations } from '../../hooks/otaQueries';

const time = z.string().regex(TIME_OF_DAY_PATTERN, 'Use a time such as 02:00');
const schema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(120),
  buildId: z.string().min(1, 'Choose a build'),
  hotelIds: z.array(z.string()).min(1, 'Choose at least one hotel'),
  tags: z.array(z.string().regex(DEVICE_TAG_PATTERN, 'Tags use lower-case letters, digits and dashes')),
  rolloutPercent: z.string().regex(/^\d+$/, 'Use a whole number').refine((v) => Number(v) >= 1 && Number(v) <= 100, 'Use 1 to 100'),
  anyTime: z.boolean(),
  windowStart: time,
  windowEnd: time,
  pauseAfterFailures: z.string().regex(/^\d+$/, 'Use a whole number, 0 to never pause'),
});
type Values = z.infer<typeof schema>;

const toValues = (c: OtaCampaign | null, builds: LauncherBuild[]): Values => ({
  name: c?.name ?? (builds[0] ? `Launcher ${builds[0].versionName || builds[0].versionCode}` : ''),
  buildId: c?.buildId ?? builds[0]?.id ?? '',
  hotelIds: c?.hotels.map((h) => h.id) ?? [],
  tags: c?.tags ?? [],
  rolloutPercent: String(c?.rolloutPercent ?? 10),
  anyTime: c ? c.windowStart === c.windowEnd : false,
  windowStart: c?.windowStart ?? '02:00',
  windowEnd: c?.windowEnd ?? '05:00',
  pauseAfterFailures: String(c?.pauseAfterFailures ?? 5),
});

interface Props {
  open: boolean;
  /** The campaign to edit, or null for a new draft. */
  campaign: OtaCampaign | null;
  builds: LauncherBuild[];
  onClose: () => void;
}

/**
 * Creates or edits a campaign. While it runs, its build, hotels and tags are fixed and its rollout
 * can only grow, so no TV that started updating is dropped.
 */
export function CampaignDialog({ open, campaign, builds, onClose }: Props) {
  const { create, update } = useOtaMutations();
  const hotels = useHotelOptions(open);
  const facets = useDeviceFacets();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const { control, handleSubmit, reset, watch, setValue, formState: { errors } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(campaign, builds) });
  useEffect(() => {
    if (!open) return;
    setError(null);
    reset(toValues(campaign, builds));
  }, [open, campaign, builds, reset]);
  const running = campaign?.status === 'running';
  const busy = create.isPending || update.isPending;
  const hotelOptions = hotels.data?.data ?? [];
  const anyTime = watch('anyTime');

  const submit = handleSubmit(async (v) => {
    setError(null);
    if (running && Number(v.rolloutPercent) < campaign.rolloutPercent) {
      setError(`A running campaign can only widen its rollout (now ${campaign.rolloutPercent}%). Pause it to narrow it.`);
      return;
    }
    const body: OtaCampaignInput = {
      name: v.name, buildId: v.buildId, hotelIds: v.hotelIds, tags: v.tags, rolloutPercent: Number(v.rolloutPercent),
      windowStart: v.anyTime ? '00:00' : v.windowStart, windowEnd: v.anyTime ? '00:00' : v.windowEnd, pauseAfterFailures: Number(v.pauseAfterFailures),
    };
    try {
      if (campaign) {
        await update.mutateAsync({ id: campaign.id, body });
        onClose();
      } else {
        const created = await create.mutateAsync(body);
        onClose();
        void navigate(`/ota/campaigns/${created.id}`);
      }
    } catch (err) {
      setError(errorMessage(err));
    }
  });

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <DialogTitle>{campaign ? 'Edit campaign' : 'New update campaign'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            {running && <Alert severity="info">The campaign is running: its build, hotels and tags are fixed. Pause it to change them.</Alert>}
            <Controller name="name" control={control} render={({ field }) => (
              <TextField {...field} label="Name" required error={!!errors.name} helperText={errors.name?.message} slotProps={{ htmlInput: { maxLength: 120 } }} />
            )} />
            <Controller name="buildId" control={control} render={({ field }) => (
              <TextField {...field} select label="Launcher build" required disabled={running} error={!!errors.buildId} helperText={errors.buildId?.message}>
                {builds.map((b) => <MenuItem key={b.id} value={b.id}>{b.versionName || b.versionCode} (code {b.versionCode})</MenuItem>)}
              </TextField>
            )} />
            <Controller name="hotelIds" control={control} render={({ field }) => (
              <Autocomplete
                multiple
                disableCloseOnSelect
                disabled={running}
                options={hotelOptions.map((h) => h.id)}
                getOptionLabel={(id) => hotelOptions.find((h) => h.id === id)?.name ?? campaign?.hotels.find((h) => h.id === id)?.name ?? id}
                value={field.value}
                onChange={(_e, v) => field.onChange(v)}
                renderValue={(value, getItemProps) => value.map((id, index) => (
                  <Chip size="small" label={hotelOptions.find((h) => h.id === id)?.name ?? campaign?.hotels.find((h) => h.id === id)?.name ?? id} {...getItemProps({ index })} key={id} />
                ))}
                renderInput={(p) => <TextField {...p} label="Hotels" required error={!!errors.hotelIds} helperText={errors.hotelIds?.message} />}
              />
            )} />
            <Controller name="tags" control={control} render={({ field }) => (
              <Autocomplete
                multiple
                freeSolo
                disabled={running}
                options={(facets.data?.tags ?? []).map((t) => t.value)}
                value={field.value}
                onChange={(_e, v) => field.onChange(v.map((t) => t.trim().toLowerCase()).filter(Boolean))}
                renderValue={(value, getItemProps) => value.map((t, index) => <Chip size="small" label={t} {...getItemProps({ index })} key={t} />)}
                renderInput={(p) => (
                  <TextField {...p} label="Only TVs tagged" error={!!errors.tags} helperText={errors.tags ? 'Tags use lower-case letters, digits and dashes' : 'Leave empty for every TV of the hotels'} />
                )}
              />
            )} />
            <Box>
              <Controller name="rolloutPercent" control={control} render={({ field }) => (
                <TextField
                  {...field}
                  label="Rollout"
                  required
                  error={!!errors.rolloutPercent}
                  helperText={errors.rolloutPercent?.message ?? 'Share of the matching TVs that update. Start small, then widen.'}
                  slotProps={{ htmlInput: { inputMode: 'numeric' }, input: { endAdornment: <Typography color="text.secondary">%</Typography> } }}
                  sx={{ width: 260 }}
                />
              )} />
              <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                {OTA_ROLLOUT_STAGES.map((p) => (
                  <Chip key={p} label={`${p}%`} size="small" onClick={() => setValue('rolloutPercent', String(p), { shouldValidate: true })} disabled={running && p < campaign.rolloutPercent} />
                ))}
              </Stack>
            </Box>
            <Box>
              <Controller name="anyTime" control={control} render={({ field }) => (
                <FormControlLabel control={<Switch checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />} label="Install at any time" />
              )} />
              {!anyTime && (
                <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: '1fr 1fr', mt: 1 }}>
                  <Controller name="windowStart" control={control} render={({ field }) => (
                    <TextField {...field} type="time" label="Install from" error={!!errors.windowStart} helperText={errors.windowStart?.message ?? 'Hotel time'} />
                  )} />
                  <Controller name="windowEnd" control={control} render={({ field }) => (
                    <TextField {...field} type="time" label="Until" error={!!errors.windowEnd} helperText={errors.windowEnd?.message ?? 'May end after midnight'} />
                  )} />
                </Box>
              )}
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                The launcher restarts to update, which takes a few seconds. TVs that are playing something wait until they are back on the home screen.
              </Typography>
            </Box>
            <Controller name="pauseAfterFailures" control={control} render={({ field }) => (
              <TextField
                {...field}
                label="Pause after failed TVs"
                error={!!errors.pauseAfterFailures}
                helperText={errors.pauseAfterFailures?.message ?? 'The campaign pauses by itself after this many failures; 0 never pauses'}
                slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                sx={{ width: 260 }}
              />
            )} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" variant="contained" loading={busy}>{campaign ? 'Save' : 'Create draft'}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
