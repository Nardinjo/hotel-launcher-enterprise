import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { passwordPolicyErrors } from '@hle/shared';
import { Alert, Button, Stack } from '@mui/material';
import { authApi } from '../api/auth';
import { errorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { usePasswordRule } from '../hooks/adminQueries';
import { PasswordField } from './PasswordField';

const makeSchema = (minLength: number) => z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password'),
    newPassword: z.string().superRefine((v, ctx) => {
      const errors = passwordPolicyErrors(v, minLength);
      if (errors.length) ctx.addIssue({ code: 'custom', message: errors.join('. ') });
    }),
    confirm: z.string(),
  })
  .refine((v) => v.newPassword === v.confirm, { path: ['confirm'], message: 'Passwords do not match' })
  .refine((v) => v.newPassword !== v.currentPassword, { path: ['newPassword'], message: 'Choose a password different from the current one' });
type FormValues = z.infer<ReturnType<typeof makeSchema>>;

export function ChangePasswordForm({ onDone, submitLabel = 'Change password' }: { onDone?: () => void; submitLabel?: string }) {
  const { setUser } = useAuth();
  const rule = usePasswordRule();
  const schema = useMemo(() => makeSchema(rule.minLength), [rule.minLength]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const { register, handleSubmit, formState, reset } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { currentPassword: '', newPassword: '', confirm: '' },
  });

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    setSuccess(false);
    try {
      const user = await authApi.changePassword(v.currentPassword, v.newPassword);
      setUser(user);
      reset();
      setSuccess(true);
      onDone?.();
    } catch (err) {
      setError(errorMessage(err));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <Stack spacing={2}>
        {error && <Alert severity="error">{error}</Alert>}
        {success && <Alert severity="success">Password changed. Your other sessions were signed out.</Alert>}
        <PasswordField label="Current password" autoComplete="current-password" fullWidth {...register('currentPassword')} error={!!formState.errors.currentPassword} helperText={formState.errors.currentPassword?.message} />
        <PasswordField
          label="New password"
          autoComplete="new-password"
          fullWidth
          {...register('newPassword')}
          error={!!formState.errors.newPassword}
          helperText={formState.errors.newPassword?.message ?? rule.text}
        />
        <PasswordField label="Confirm new password" autoComplete="new-password" fullWidth {...register('confirm')} error={!!formState.errors.confirm} helperText={formState.errors.confirm?.message} />
        <Button type="submit" variant="contained" loading={formState.isSubmitting} sx={{ alignSelf: 'flex-start' }}>
          {submitLabel}
        </Button>
      </Stack>
    </form>
  );
}
