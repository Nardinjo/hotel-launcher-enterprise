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
  MenuItem,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined';
import { API_KEY_EXCLUDED_PERMISSIONS, API_KEY_EXPIRY_DAYS, API_KEY_HEADER, API_KEY_NAME_MAX, API_PREFIX, type ApiKeyInput, type CreatedApiKey, type PermissionKey } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useApiKeyMutations } from '../../hooks/adminQueries';
import { useHotelOptions } from '../../hooks/fleetQueries';
import { usePermissionCatalog } from '../../hooks/queries';
import { PermissionMatrix } from '../roles/PermissionMatrix';

const schema = z
  .object({
    name: z.string().trim().min(1, 'Name the system that will use the key').max(API_KEY_NAME_MAX),
    permissions: z.array(z.string()).min(1, 'Choose at least one permission'),
    allHotels: z.boolean(),
    hotelIds: z.array(z.string()),
    expiry: z.string(),
  })
  .refine((v) => v.allHotels || v.hotelIds.length > 0, { path: ['hotelIds'], message: 'Choose at least one hotel' });
type FormValues = z.infer<typeof schema>;

const EXPIRY_LABEL: Record<number, string> = { 30: '30 days', 90: '90 days', 180: '6 months', 365: '1 year' };

/** Shown once after creation: the only time the key can be read. */
function SecretView({ created, onClose }: { created: CreatedApiKey; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const example = `curl -H "${API_KEY_HEADER}: ${created.secret}" ${window.location.origin}${API_PREFIX}/hotels`;
  return (
    <>
      <DialogTitle>Copy the key now</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Alert severity="warning">This is the only time the key is shown. Store it in the other system's settings or a password manager; if it is lost, revoke it and make a new one.</Alert>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', p: 1.5, borderRadius: 1, bgcolor: 'action.hover' }}>
            <Typography component="code" sx={{ fontFamily: 'monospace', fontSize: 13, wordBreak: 'break-all', flex: 1 }} aria-label="API key">{created.secret}</Typography>
            <Tooltip title={copied ? 'Copied' : 'Copy'}>
              <IconButton aria-label="Copy API key" onClick={() => void navigator.clipboard?.writeText(created.secret).then(() => setCopied(true))}><ContentCopyOutlined fontSize="small" /></IconButton>
            </Tooltip>
          </Stack>
          <Box>
            <Typography variant="subtitle2" gutterBottom>Using it</Typography>
            <Typography variant="body2" color="text.secondary" gutterBottom>Send the key in the {API_KEY_HEADER} header with every request to the API:</Typography>
            <Typography component="pre" sx={{ fontFamily: 'monospace', fontSize: 12, p: 1.5, borderRadius: 1, bgcolor: 'action.hover', whiteSpace: 'pre-wrap', wordBreak: 'break-all', m: 0 }}>{example}</Typography>
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button variant="contained" onClick={onClose}>Done</Button>
      </DialogActions>
    </>
  );
}

export function ApiKeyDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, can } = useAuth();
  const catalog = usePermissionCatalog();
  const hotels = useHotelOptions(open);
  const { create } = useApiKeyMutations();
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedApiKey | null>(null);
  const canAllHotels = !!user?.allHotels;
  const { control, register, handleSubmit, reset, formState } = useForm<FormValues>({ resolver: zodResolver(schema) });
  const hotelList = (hotels.data?.data ?? []).filter((h) => canAllHotels || user?.hotelIds.includes(h.id));

  useEffect(() => {
    if (open) {
      reset({ name: '', permissions: [], allHotels: canAllHotels, hotelIds: [], expiry: '365' });
      setCreated(null);
      setError(null);
    }
  }, [open, reset, canAllHotels]);

  const grantable = (p: PermissionKey) => can(p) && !API_KEY_EXCLUDED_PERMISSIONS.includes(p);

  const onSubmit = handleSubmit(async (v) => {
    setError(null);
    const input: ApiKeyInput = {
      name: v.name,
      permissions: v.permissions as PermissionKey[],
      allHotels: v.allHotels,
      hotelIds: v.allHotels ? [] : v.hotelIds,
      expiresInDays: v.expiry === 'never' ? null : Number(v.expiry),
    };
    try {
      setCreated(await create.mutateAsync(input));
    } catch (err) {
      setError(errorMessage(err));
    }
  });

  return (
    <Dialog open={open} onClose={formState.isSubmitting ? undefined : onClose} maxWidth="md" fullWidth>
      {created ? (
        <SecretView created={created} onClose={onClose} />
      ) : (
        <form onSubmit={(e) => void onSubmit(e)} noValidate>
          <DialogTitle>New API key</DialogTitle>
          <DialogContent>
            <Stack spacing={2.5} sx={{ pt: 1 }}>
              <Typography variant="body2" color="text.secondary">
                A key lets another system, such as a property management system, use the API. It acts for you: it never does more than you can, and stops working if your account is disabled.
              </Typography>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField {...register('name')} label="Name" placeholder="e.g. Opera PMS" fullWidth required error={!!formState.errors.name} helperText={formState.errors.name?.message ?? 'Which system uses it'} />
                <Controller
                  control={control}
                  name="expiry"
                  render={({ field }) => (
                    <TextField select label="Expires after" {...field} value={field.value ?? '365'} sx={{ minWidth: { sm: 200 } }} helperText="Rotate keys regularly">
                      {API_KEY_EXPIRY_DAYS.map((d) => <MenuItem key={d} value={String(d)}>{EXPIRY_LABEL[d]}</MenuItem>)}
                      <MenuItem value="never">Never</MenuItem>
                    </TextField>
                  )}
                />
              </Stack>
              <Controller
                control={control}
                name="allHotels"
                render={({ field }) => (
                  <Stack spacing={1}>
                    <Typography variant="subtitle2">Hotels</Typography>
                    <RadioGroup row value={field.value ? 'all' : 'selected'} onChange={(e) => field.onChange(e.target.value === 'all')}>
                      <FormControlLabel value="all" control={<Radio />} label="All hotels" disabled={!canAllHotels} />
                      <FormControlLabel value="selected" control={<Radio />} label="Selected hotels" />
                    </RadioGroup>
                    {!field.value && (
                      <Controller
                        control={control}
                        name="hotelIds"
                        render={({ field: hf }) => (
                          <Autocomplete
                            multiple
                            loading={hotels.isLoading}
                            options={hotelList}
                            getOptionLabel={(h) => h.name}
                            isOptionEqualToValue={(a, b) => a.id === b.id}
                            value={hotelList.filter((h) => (hf.value ?? []).includes(h.id))}
                            onChange={(_e, value) => hf.onChange(value.map((h) => h.id))}
                            renderValue={(value, getItemProps) => value.map((h, index) => <Chip size="small" label={h.name} {...getItemProps({ index })} key={h.id} />)}
                            renderInput={(params) => <TextField {...params} label="Hotels" error={!!formState.errors.hotelIds} helperText={formState.errors.hotelIds?.message ?? 'The key only sees these hotels, their rooms and TVs'} />}
                          />
                        )}
                      />
                    )}
                  </Stack>
                )}
              />
              <Box>
                <Typography variant="subtitle2">Permissions</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                  Give only what the system needs. Managing users, roles, keys, settings and backups, and remote assistance, are never available to keys.
                </Typography>
                {formState.errors.permissions && <Alert severity="error" sx={{ mb: 1 }}>{formState.errors.permissions.message}</Alert>}
                <QueryState isLoading={catalog.isLoading} error={catalog.error} onRetry={() => void catalog.refetch()}>
                  <Controller
                    control={control}
                    name="permissions"
                    render={({ field }) => <PermissionMatrix catalog={catalog.data ?? []} value={(field.value ?? []) as PermissionKey[]} onChange={field.onChange} grantable={grantable} />}
                  />
                </QueryState>
              </Box>
              {error && <Alert severity="error">{error}</Alert>}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose} disabled={formState.isSubmitting}>Cancel</Button>
            <Button type="submit" variant="contained" loading={formState.isSubmitting}>Create key</Button>
          </DialogActions>
        </form>
      )}
    </Dialog>
  );
}
