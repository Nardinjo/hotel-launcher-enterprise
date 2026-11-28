import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Alert,
  Autocomplete,
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Stack,
  TextField,
} from '@mui/material';
import { PASSWORD_POLICY, passwordPolicyErrors, type Role, type User } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { PasswordField } from '../../components/PasswordField';
import { useUserMutations } from '../../hooks/queries';

const baseSchema = z.object({
  email: z.email('Enter a valid email address'),
  fullName: z.string().trim().min(1, 'Name is required').max(120),
  roleIds: z.array(z.string()),
  password: z.string(),
  mustChangePassword: z.boolean(),
});
type FormValues = z.infer<typeof baseSchema>;

const createSchema = baseSchema.superRefine((v, ctx) => {
  const errors = passwordPolicyErrors(v.password);
  if (errors.length) ctx.addIssue({ code: 'custom', path: ['password'], message: errors.join('. ') });
});

interface Props {
  open: boolean;
  user: User | null;
  roles: Role[];
  isSelf: boolean;
  onClose: () => void;
}

export function UserFormDialog({ open, user, roles, isSelf, onClose }: Props) {
  const editing = Boolean(user);
  const { create, update } = useUserMutations();
  const [error, setError] = useState<string | null>(null);
  const { control, register, handleSubmit, reset, formState } = useForm<FormValues>({
    resolver: zodResolver(editing ? baseSchema : createSchema),
    defaultValues: { email: '', fullName: '', roleIds: [], password: '', mustChangePassword: true },
  });

  useEffect(() => {
    if (open) {
      setError(null);
      reset({ email: user?.email ?? '', fullName: user?.fullName ?? '', roleIds: user?.roles.map((r) => r.id) ?? [], password: '', mustChangePassword: true });
    }
  }, [open, user, reset]);

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try {
      if (user) {
        await update.mutateAsync({ id: user.id, body: { email: v.email, fullName: v.fullName, ...(isSelf ? {} : { roleIds: v.roleIds }) } });
      } else {
        await create.mutateAsync({ email: v.email, fullName: v.fullName, roleIds: v.roleIds, password: v.password, mustChangePassword: v.mustChangePassword });
      }
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  });

  return (
    <Dialog open={open} onClose={formState.isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth>
      <form onSubmit={onSubmit} noValidate>
        <DialogTitle>{editing ? 'Edit user' : 'New user'}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField label="Full name" fullWidth autoFocus {...register('fullName')} error={!!formState.errors.fullName} helperText={formState.errors.fullName?.message} />
            <TextField label="Email" type="email" fullWidth autoComplete="off" {...register('email')} error={!!formState.errors.email} helperText={formState.errors.email?.message} />
            <Controller
              control={control}
              name="roleIds"
              render={({ field }) => (
                <Autocomplete
                  multiple
                  disabled={isSelf}
                  options={roles}
                  getOptionLabel={(r) => r.name}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  value={roles.filter((r) => field.value.includes(r.id))}
                  onChange={(_e, value) => field.onChange(value.map((r) => r.id))}
                  renderValue={(value, getItemProps) => value.map((r, index) => <Chip size="small" label={r.name} {...getItemProps({ index })} key={r.id} />)}
                  renderInput={(params) => <TextField {...params} label="Roles" helperText={isSelf ? 'You cannot change your own roles' : 'Users get the combined permissions of all their roles'} />}
                />
              )}
            />
            {!editing && (
              <>
                <PasswordField
                  label="Initial password"
                  autoComplete="new-password"
                  fullWidth
                  {...register('password')}
                  error={!!formState.errors.password}
                  helperText={formState.errors.password?.message ?? PASSWORD_POLICY.description}
                />
                <Controller
                  control={control}
                  name="mustChangePassword"
                  render={({ field }) => (
                    <FormControlLabel control={<Checkbox checked={field.value} onChange={(e) => field.onChange(e.target.checked)} />} label="Require a new password at first sign-in" />
                  )}
                />
              </>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={formState.isSubmitting}>Cancel</Button>
          <Button type="submit" variant="contained" loading={formState.isSubmitting}>{editing ? 'Save' : 'Create user'}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
