import { useEffect, useState } from 'react';
import { Controller, FormProvider, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Grid, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { GUEST_LANGUAGES, type MessageTemplate } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useMessageMutations } from '../../hooks/messageQueries';
import { MessagePreview } from './MessagePreview';
import { MessageTextFields } from './MessageTextFields';
import { contentFields, toContent, toContentValues, type ContentValues } from './messageForm';

const schema = z.object({ ...contentFields, name: z.string().trim().min(1, 'Enter a name').max(120) });
type Values = z.infer<typeof schema> & ContentValues;
const ALL_LANGUAGES = Object.keys(GUEST_LANGUAGES);

const toValues = (t: MessageTemplate | null): Values => ({ ...toContentValues(t), name: t?.name ?? '' });

/** Saved texts staff start messages from; shared by every hotel. */
export function TemplateDialog({ open, template, onClose }: { open: boolean; template: MessageTemplate | null; onClose: () => void }) {
  const { can } = useAuth();
  const { createTemplate, updateTemplate } = useMessageMutations();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(template) });
  const { control, handleSubmit, reset, watch, formState: { errors } } = form;
  useEffect(() => {
    if (!open) return;
    setError(null);
    reset(toValues(template));
  }, [open, template, reset]);
  const busy = createTemplate.isPending || updateTemplate.isPending;
  const values = watch();

  const submit = handleSubmit(async (v) => {
    setError(null);
    const body = { ...toContent(v), name: v.name.trim() };
    try {
      if (template) await updateTemplate.mutateAsync({ id: template.id, body });
      else await createTemplate.mutateAsync(body);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  });

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="lg" fullWidth>
      <FormProvider {...form}>
        <form onSubmit={(e) => void submit(e)} noValidate>
          <DialogTitle>{template ? `Edit ${template.name}` : 'New template'}</DialogTitle>
          <DialogContent>
            {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
            <Grid container spacing={3}>
              <Grid size={{ xs: 12, md: 7 }}>
                <Stack spacing={2} sx={{ pt: 1 }}>
                  <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '2fr 1fr' } }}>
                    <Controller name="name" control={control} render={({ field }) => (
                      <TextField {...field} label="Template name" required autoFocus={!template} error={!!errors.name} helperText={errors.name?.message} slotProps={{ htmlInput: { maxLength: 120 } }} />
                    )} />
                    <Controller name="kind" control={control} render={({ field }) => (
                      <TextField {...field} select label="Kind">
                        <MenuItem value="message">Message</MenuItem>
                        <MenuItem value="emergency" disabled={!can('messages.emergency')}>Emergency broadcast</MenuItem>
                      </TextField>
                    )} />
                  </Box>
                  <MessageTextFields languages={ALL_LANGUAGES} />
                </Stack>
              </Grid>
              <Grid size={{ xs: 12, md: 5 }}>
                <Typography variant="subtitle2" sx={{ mt: 1, mb: 1 }}>On the TV</Typography>
                <MessagePreview content={toContent(values)} />
              </Grid>
            </Grid>
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="submit" variant="contained" loading={busy}>{template ? 'Save' : 'Create template'}</Button>
          </DialogActions>
        </form>
      </FormProvider>
    </Dialog>
  );
}
