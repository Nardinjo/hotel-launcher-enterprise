import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import type { Permission, PermissionKey, Role } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useRoleMutations } from '../../hooks/queries';
import { PermissionMatrix } from './PermissionMatrix';

const schema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/, 'Use 2-64 lowercase letters, digits or underscores, starting with a letter'),
  name: z.string().trim().min(1, 'Name is required').max(120),
  description: z.string().max(500),
  permissions: z.array(z.string()),
});
type FormValues = z.infer<typeof schema>;

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^[^a-z]+/, '').slice(0, 64);
}

interface Props {
  open: boolean;
  role: Role | null;
  catalog: Permission[];
  readOnly: boolean;
  onClose: () => void;
}

export function RoleEditorDialog({ open, role, catalog, readOnly, onClose }: Props) {
  const { can } = useAuth();
  const { create, update } = useRoleMutations();
  const [error, setError] = useState<string | null>(null);
  const editing = Boolean(role);
  const locked = readOnly || role?.key === 'super_admin';
  const { control, register, handleSubmit, reset, setValue, formState, getFieldState } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { key: '', name: '', description: '', permissions: [] },
  });

  useEffect(() => {
    if (open) {
      setError(null);
      reset({ key: role?.key ?? '', name: role?.name ?? '', description: role?.description ?? '', permissions: role?.permissions ?? [] });
    }
  }, [open, role, reset]);

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    try {
      const permissions = v.permissions as PermissionKey[];
      if (role) await update.mutateAsync({ id: role.id, body: { name: v.name, description: v.description, ...(role.key === 'super_admin' ? {} : { permissions }) } });
      else await create.mutateAsync({ key: v.key, name: v.name, description: v.description, permissions });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  });

  return (
    <Dialog open={open} onClose={formState.isSubmitting ? undefined : onClose} maxWidth="md" fullWidth scroll="paper">
      <form onSubmit={onSubmit} noValidate style={{ display: 'contents' }}>
        <DialogTitle>{readOnly ? role?.name : editing ? 'Edit role' : 'New role'}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {error && <Alert severity="error">{error}</Alert>}
            {role?.key === 'super_admin' && <Alert severity="info">The Super Administrator role always holds every permission.</Alert>}
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                label="Name"
                fullWidth
                disabled={readOnly}
                {...register('name', {
                  onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                    if (!editing && !getFieldState('key').isDirty) setValue('key', slugify(e.target.value));
                  },
                })}
                error={!!formState.errors.name}
                helperText={formState.errors.name?.message}
              />
              <TextField
                label="Key"
                fullWidth
                disabled={editing}
                {...register('key')}
                error={!!formState.errors.key}
                helperText={formState.errors.key?.message ?? 'Stable identifier used by integrations'}
                slotProps={{ htmlInput: { style: { fontFamily: 'monospace' } } }}
              />
            </Stack>
            <TextField label="Description" fullWidth multiline minRows={2} disabled={readOnly} {...register('description')} />
            <Typography variant="subtitle2" sx={{ pt: 1 }}>Permissions</Typography>
            <Controller
              control={control}
              name="permissions"
              render={({ field }) => (
                <PermissionMatrix
                  catalog={catalog}
                  value={field.value as PermissionKey[]}
                  onChange={field.onChange}
                  disabled={locked}
                  grantable={(k) => can(k)}
                />
              )}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={formState.isSubmitting}>{readOnly ? 'Close' : 'Cancel'}</Button>
          {!readOnly && <Button type="submit" variant="contained" loading={formState.isSubmitting}>{editing ? 'Save' : 'Create role'}</Button>}
        </DialogActions>
      </form>
    </Dialog>
  );
}
