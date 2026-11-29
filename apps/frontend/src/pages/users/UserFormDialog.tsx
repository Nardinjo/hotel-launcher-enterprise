import { useEffect, useMemo, useState } from 'react';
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
  Radio,
  RadioGroup,
  Stack,
  Typography,
  TextField,
} from '@mui/material';
import { passwordPolicyErrors, type Role, type User } from '@hle/shared';
import { usePasswordRule } from '../../hooks/adminQueries';
import { errorMessage } from '../../api/client';
import { PasswordField } from '../../components/PasswordField';
import { useAuth } from '../../context/AuthContext';
import { useHotelOptions } from '../../hooks/fleetQueries';
import { useUserMutations } from '../../hooks/queries';

const baseSchema = z.object({
  email: z.email('Enter a valid email address'),
  fullName: z.string().trim().min(1, 'Name is required').max(120),
  roleIds: z.array(z.string()),
  password: z.string(),
  mustChangePassword: z.boolean(),
  allHotels: z.boolean(),
  hotelIds: z.array(z.string()),
});
type FormValues = z.infer<typeof baseSchema>;

const makeCreateSchema = (minLength: number) => baseSchema.superRefine((v, ctx) => {
  if (!v.allHotels && v.hotelIds.length === 0) ctx.addIssue({ code: 'custom', path: ['hotelIds'], message: 'Choose at least one hotel, or give access to all hotels' });
  const errors = passwordPolicyErrors(v.password, minLength);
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
  const rule = usePasswordRule();
  const createSchema = useMemo(() => makeCreateSchema(rule.minLength), [rule.minLength]);
  const { control, register, handleSubmit, reset, formState } = useForm<FormValues>({
    resolver: zodResolver(editing ? baseSchema : createSchema),
    defaultValues: { email: '', fullName: '', roleIds: [], password: '', mustChangePassword: true, allHotels: false, hotelIds: [] },
  });
  const { user: me, can } = useAuth();
  const hotels = useHotelOptions(open && can('hotels.read'));
  const hotelList = hotels.data?.data ?? [];
  const canGrantAll = !!me?.allHotels;

  useEffect(() => {
    if (open) {
      setError(null);
      reset({
        email: user?.email ?? '',
        fullName: user?.fullName ?? '',
        roleIds: user?.roles.map((r) => r.id) ?? [],
        password: '',
        mustChangePassword: true,
        allHotels: user ? user.allHotels : !!me?.allHotels,
        hotelIds: user?.hotelIds ?? (me && !me.allHotels ? me.hotelIds : []),
      });
    }
  }, [open, user, me, reset]);

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    const access = { allHotels: v.allHotels, hotelIds: v.allHotels ? [] : v.hotelIds };
    try {
      if (user) {
        await update.mutateAsync({ id: user.id, body: { email: v.email, fullName: v.fullName, ...(isSelf ? {} : { roleIds: v.roleIds, ...access }) } });
      } else {
        await create.mutateAsync({ email: v.email, fullName: v.fullName, roleIds: v.roleIds, password: v.password, mustChangePassword: v.mustChangePassword, ...access });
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
            <Controller
              control={control}
              name="allHotels"
              render={({ field }) => (
                <Stack spacing={1}>
                  <Typography variant="subtitle2">Hotel access</Typography>
                  <RadioGroup row value={field.value ? 'all' : 'selected'} onChange={(e) => field.onChange(e.target.value === 'all')}>
                    <FormControlLabel value="all" control={<Radio />} label="All hotels" disabled={isSelf || !canGrantAll} />
                    <FormControlLabel value="selected" control={<Radio />} label="Selected hotels" disabled={isSelf} />
                  </RadioGroup>
                  {!field.value && (
                    <Controller
                      control={control}
                      name="hotelIds"
                      render={({ field: hf }) => (
                        <Autocomplete
                          multiple
                          disabled={isSelf}
                          loading={hotels.isLoading}
                          options={hotelList}
                          getOptionLabel={(h) => h.name}
                          isOptionEqualToValue={(a, b) => a.id === b.id}
                          value={hotelList.filter((h) => hf.value.includes(h.id))}
                          onChange={(_e, value) => hf.onChange(value.map((h) => h.id))}
                          renderValue={(value, getItemProps) => value.map((h, index) => <Chip size="small" label={h.name} {...getItemProps({ index })} key={h.id} />)}
                          renderInput={(params) => (
                            <TextField
                              {...params}
                              label="Hotels"
                              error={!!formState.errors.hotelIds}
                              helperText={formState.errors.hotelIds?.message ?? (isSelf ? 'You cannot change your own hotel access' : 'The user only sees these hotels, their rooms and their TVs')}
                            />
                          )}
                        />
                      )}
                    />
                  )}
                </Stack>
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
                  helperText={formState.errors.password?.message ?? rule.text}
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
