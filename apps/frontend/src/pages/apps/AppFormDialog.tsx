import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField } from '@mui/material';
import { APP_CATEGORIES, PACKAGE_NAME_PATTERN, type AppCategory, type ManagedApp } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { useAppMutations } from '../../hooks/appQueries';
import { CATEGORY_LABELS } from './appStatus';

const schema = z.object({
  packageName: z.string().trim().max(255).regex(PACKAGE_NAME_PATTERN, 'Use a package name like com.example.app'),
  label: z.string().trim().min(1, 'Enter a name').max(120),
  description: z.string().trim().max(500),
  category: z.enum(APP_CATEGORIES),
});
type Values = z.infer<typeof schema>;

const toValues = (a: ManagedApp | null): Values => ({ packageName: a?.packageName ?? '', label: a?.label ?? '', description: a?.description ?? '', category: a?.category ?? 'other' });

/**
 * Edits an app's details, or (with no app) adds one that is already on the TVs, such as a
 * preinstalled streaming app, so hotels can put it on their home screen.
 */
export function AppFormDialog({ open, app, onClose }: { open: boolean; app: ManagedApp | null; onClose: () => void }) {
  const { create, update } = useAppMutations();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const { control, handleSubmit, reset, formState: { errors } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(app) });
  useEffect(() => {
    if (!open) return;
    setError(null);
    reset(toValues(app));
  }, [open, app, reset]);
  const busy = create.isPending || update.isPending;

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      if (app) {
        await update.mutateAsync({ id: app.id, body: { label: v.label, description: v.description, category: v.category } });
        onClose();
      } else {
        const created = await create.mutateAsync({ packageName: v.packageName, label: v.label, description: v.description, category: v.category });
        onClose();
        void navigate(`/apps/${created.id}?tab=hotels`);
      }
    } catch (err) {
      setError(errorMessage(err));
    }
  });

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <DialogTitle>{app ? 'App details' : 'Add an app that is already on the TVs'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <Controller name="packageName" control={control} render={({ field }) => (
              <TextField
                {...field}
                label="Package name"
                required
                disabled={!!app}
                autoFocus={!app}
                placeholder="com.google.android.youtube.tv"
                error={!!errors.packageName}
                helperText={errors.packageName?.message ?? (app ? 'Read from the APK; it cannot change' : 'The Android package id, from the app’s Play Store address (id=…)')}
                slotProps={{ htmlInput: { spellCheck: false } }}
              />
            )} />
            <Controller name="label" control={control} render={({ field }) => (
              <TextField {...field} label="Name on the TV" required autoFocus={!!app} error={!!errors.label} helperText={errors.label?.message} slotProps={{ htmlInput: { maxLength: 120 } }} />
            )} />
            <Controller name="category" control={control} render={({ field }) => (
              <TextField {...field} select label="Category" onChange={(e) => field.onChange(e.target.value as AppCategory)}>
                {APP_CATEGORIES.map((c) => <MenuItem key={c} value={c}>{CATEGORY_LABELS[c]}</MenuItem>)}
              </TextField>
            )} />
            <Controller name="description" control={control} render={({ field }) => (
              <TextField {...field} label="Description" multiline minRows={2} error={!!errors.description} helperText={errors.description?.message ?? 'For staff; not shown to guests'} slotProps={{ htmlInput: { maxLength: 500 } }} />
            )} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" variant="contained" loading={busy}>{app ? 'Save' : 'Add app'}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
