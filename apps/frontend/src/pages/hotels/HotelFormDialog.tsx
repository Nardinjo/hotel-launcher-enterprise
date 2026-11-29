import { useEffect, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField } from '@mui/material';
import type { Hotel } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { useHotelMutations } from '../../hooks/fleetQueries';

const schema = z.object({
  code: z.string().trim().regex(/^[A-Za-z0-9_-]{2,32}$/, 'Use 2-32 letters, digits, dashes or underscores'),
  name: z.string().trim().min(1, 'Name is required').max(160),
  timezone: z.string().min(1, 'Choose a time zone'),
  addressLine: z.string().max(255),
  city: z.string().max(120),
  country: z.string().trim().refine((v) => v === '' || /^[A-Za-z]{2}$/.test(v), 'Use a two-letter country code'),
  phone: z.string().max(40),
  email: z.string().trim().refine((v) => v === '' || z.email().safeParse(v).success, 'Enter a valid email'),
  defaultLanguage: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/, 'Use a code such as en or en-GB'),
  status: z.enum(['active', 'inactive']),
  notes: z.string().max(5000),
});
type FormValues = z.infer<typeof schema>;

const TIMEZONES: string[] = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : ['UTC'];
const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;

export function HotelFormDialog({ open, hotel, onClose, onSaved }: { open: boolean; hotel: Hotel | null; onClose: () => void; onSaved?: (h: Hotel) => void }) {
  const { create, update } = useHotelMutations();
  const [error, setError] = useState<string | null>(null);
  const defaults = useMemo<FormValues>(
    () => ({
      code: hotel?.code ?? '',
      name: hotel?.name ?? '',
      timezone: hotel?.timezone ?? browserTz ?? 'UTC',
      addressLine: hotel?.addressLine ?? '',
      city: hotel?.city ?? '',
      country: hotel?.country ?? '',
      phone: hotel?.phone ?? '',
      email: hotel?.email ?? '',
      defaultLanguage: hotel?.defaultLanguage ?? 'en',
      status: hotel?.status ?? 'active',
      notes: hotel?.notes ?? '',
    }),
    [hotel],
  );
  const { control, register, handleSubmit, reset, formState } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: defaults });

  useEffect(() => {
    if (open) {
      setError(null);
      reset(defaults);
    }
  }, [open, defaults, reset]);

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    const body = { ...v, country: v.country ? v.country.toUpperCase() : null };
    try {
      const saved = hotel ? await update.mutateAsync({ id: hotel.id, body }) : await create.mutateAsync(body);
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  });

  const field = (name: keyof FormValues, label: string, extra: Record<string, unknown> = {}) => (
    <TextField label={label} fullWidth {...register(name)} error={!!formState.errors[name]} helperText={formState.errors[name]?.message} {...extra} />
  );

  return (
    <Dialog open={open} onClose={formState.isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth>
      <form onSubmit={onSubmit} noValidate>
        <DialogTitle>{hotel ? 'Edit hotel' : 'New hotel'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '2fr 1fr' } }}>
              {field('name', 'Hotel name', { autoFocus: true })}
              {field('code', 'Code', { helperText: formState.errors.code?.message ?? 'Short unique identifier' })}
            </Box>
            <Controller
              control={control}
              name="timezone"
              render={({ field: f }) => (
                <Autocomplete
                  options={TIMEZONES}
                  value={f.value}
                  onChange={(_e, v) => f.onChange(v ?? '')}
                  disableClearable
                  renderInput={(p) => <TextField {...p} label="Time zone" error={!!formState.errors.timezone} helperText={formState.errors.timezone?.message} />}
                />
              )}
            />
            {field('addressLine', 'Address')}
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '2fr 1fr' } }}>
              {field('city', 'City')}
              {field('country', 'Country (ISO)', { slotProps: { htmlInput: { maxLength: 2, style: { textTransform: 'uppercase' } } } })}
            </Box>
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
              {field('phone', 'Phone')}
              {field('email', 'Email')}
            </Box>
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
              {field('defaultLanguage', 'Default guest language')}
              <Controller
                control={control}
                name="status"
                render={({ field: f }) => (
                  <TextField select label="Status" fullWidth value={f.value} onChange={f.onChange}>
                    <MenuItem value="active">Active</MenuItem>
                    <MenuItem value="inactive">Inactive</MenuItem>
                  </TextField>
                )}
              />
            </Box>
            {field('notes', 'Internal notes', { multiline: true, minRows: 2 })}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={formState.isSubmitting}>Cancel</Button>
          <Button type="submit" variant="contained" loading={formState.isSubmitting}>{hotel ? 'Save' : 'Create hotel'}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
