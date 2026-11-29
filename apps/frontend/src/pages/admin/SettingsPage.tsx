import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Button, Card, CardContent, CardHeader, FormControlLabel, Grid, MenuItem, Stack, Switch, TextField, Typography } from '@mui/material';
import { AUDIT_RETENTION_MIN_DAYS, PLATFORM_NAME_MAX, SETTING_LIMITS, type SystemSettings } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useSettings, useSettingsMutation } from '../../hooks/adminQueries';
import { formatDateTime } from '../../utils/format';

const ranged = (key: keyof typeof SETTING_LIMITS) =>
  z.number({ error: 'Enter a number' }).int('Use a whole number').min(SETTING_LIMITS[key].min, `At least ${SETTING_LIMITS[key].min}`).max(SETTING_LIMITS[key].max, `At most ${SETTING_LIMITS[key].max}`);

const schema = z.object({
  platformName: z.string().trim().min(1, 'Enter a name').max(PLATFORM_NAME_MAX),
  supportEmail: z.union([z.literal(''), z.email('Enter an email address')]),
  supportPhone: z.string().trim().max(40).regex(/^[0-9+()\-.\s]*$/, 'Use digits, spaces and + ( ) - .'),
  passwordMinLength: ranged('passwordMinLength'),
  requireTwoFactor: z.boolean(),
  sessionDays: ranged('sessionDays'),
  maxFailedLogins: ranged('maxFailedLogins'),
  lockoutMinutes: ranged('lockoutMinutes'),
  auditRetentionDays: ranged('auditRetentionDays'),
  deviceEventRetentionDays: ranged('deviceEventRetentionDays'),
  usageRetentionDays: ranged('usageRetentionDays'),
  dailyBackup: z.boolean(),
  backupHourUtc: ranged('backupHourUtc'),
  backupsToKeep: ranged('backupsToKeep'),
}) satisfies z.ZodType<SystemSettings>;

const AUDIT_CHOICES = [
  { days: 0, label: 'Keep for ever' },
  { days: AUDIT_RETENTION_MIN_DAYS, label: '90 days' },
  { days: 365, label: '1 year' },
  { days: 730, label: '2 years' },
  { days: 1825, label: '5 years' },
  { days: 3650, label: '10 years' },
];

/** "02:00 UTC (04:00 here)". */
function hourLabel(hour: number): string {
  const at = new Date(Date.UTC(2026, 0, 15, hour));
  const local = at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return `${String(hour).padStart(2, '0')}:00 UTC (${local} here)`;
}

export function SettingsPage() {
  const { can, user } = useAuth();
  const canEdit = can('settings.manage');
  const settings = useSettings();
  const save = useSettingsMutation();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const { control, register, handleSubmit, reset, formState } = useForm<SystemSettings>({ resolver: zodResolver(schema) });
  const data = settings.data;
  useEffect(() => {
    if (data) reset(data.settings);
  }, [data, reset]);

  const onSubmit = handleSubmit(async (values) => {
    setMessage(null);
    const changed = Object.fromEntries(Object.entries(values).filter(([k, v]) => data?.settings[k as keyof SystemSettings] !== v)) as Partial<SystemSettings>;
    try {
      const res = await save.mutateAsync(changed);
      reset(res.settings);
      setMessage({ ok: true, text: Object.keys(changed).length ? 'Settings saved.' : 'Nothing changed.' });
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
    }
  });

  const num = (name: keyof SystemSettings, label: string, help: string, unit?: string) => (
    <TextField
      {...register(name, { valueAsNumber: true })}
      type="number"
      label={label}
      fullWidth
      disabled={!canEdit}
      error={!!formState.errors[name]}
      helperText={formState.errors[name]?.message ?? help}
      slotProps={{ input: { endAdornment: unit ? <Typography variant="body2" color="text.secondary" sx={{ ml: 1, whiteSpace: 'nowrap' }}>{unit}</Typography> : undefined } }}
    />
  );

  return (
    <>
      <PageHeader title="System settings" subtitle="How the platform presents itself, its sign-in rules, how long history is kept and when the database is backed up." />
      <QueryState isLoading={settings.isLoading} error={settings.error} onRetry={() => void settings.refetch()}>
        {data && (
          <form onSubmit={(e) => void onSubmit(e)} noValidate>
            <Stack spacing={2}>
              {!canEdit && <Alert severity="info">You can see these settings; changing them needs the "Change system settings" permission.</Alert>}
              <Card>
                <CardHeader title="General" subheader="Shown on the sign-in page and in the web admin" />
                <CardContent sx={{ pt: 0 }}>
                  <Grid container spacing={2}>
                    <Grid size={{ xs: 12, md: 4 }}>
                      <TextField {...register('platformName')} label="Platform name" fullWidth required disabled={!canEdit} error={!!formState.errors.platformName} helperText={formState.errors.platformName?.message ?? 'For example your hotel group\'s name'} />
                    </Grid>
                    <Grid size={{ xs: 12, md: 4 }}>
                      <TextField {...register('supportEmail')} label="Support email" type="email" fullWidth disabled={!canEdit} error={!!formState.errors.supportEmail} helperText={formState.errors.supportEmail?.message ?? 'Shown to staff who cannot sign in'} />
                    </Grid>
                    <Grid size={{ xs: 12, md: 4 }}>
                      <TextField {...register('supportPhone')} label="Support phone" fullWidth disabled={!canEdit} error={!!formState.errors.supportPhone} helperText={formState.errors.supportPhone?.message ?? 'Optional'} />
                    </Grid>
                  </Grid>
                </CardContent>
              </Card>

              <Card>
                <CardHeader title="Sign-in and passwords" subheader="Apply to new passwords and new sign-ins" />
                <CardContent sx={{ pt: 0 }}>
                  <Grid container spacing={2}>
                    <Grid size={{ xs: 12, sm: 6, md: 3 }}>{num('passwordMinLength', 'Minimum password length', 'Plus an uppercase letter, a lowercase letter and a digit', 'characters')}</Grid>
                    <Grid size={{ xs: 12, sm: 6, md: 3 }}>{num('sessionDays', 'Stay signed in for', 'Unused sign-ins end after this', 'days')}</Grid>
                    <Grid size={{ xs: 12, sm: 6, md: 3 }}>{num('maxFailedLogins', 'Lock after failed attempts', 'Wrong passwords in a row')}</Grid>
                    <Grid size={{ xs: 12, sm: 6, md: 3 }}>{num('lockoutMinutes', 'Lock for', 'Then the account opens again', 'minutes')}</Grid>
                    <Grid size={12}>
                      <Controller
                        control={control}
                        name="requireTwoFactor"
                        render={({ field }) => {
                          const blocked = !field.value && !user?.twoFactorEnabled;
                          return (
                            <Stack spacing={0.5}>
                              <FormControlLabel
                                control={<Switch checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} disabled={!canEdit || blocked} />}
                                label="Require two-step sign-in for everyone"
                              />
                              <Typography variant="body2" color="text.secondary">
                                {blocked
                                  ? 'Turn on two-step sign-in for your own account first, in My account.'
                                  : 'Users without it are asked to set up an authenticator app at their next sign-in, before they can do anything else. API keys keep working.'}
                              </Typography>
                            </Stack>
                          );
                        }}
                      />
                    </Grid>
                  </Grid>
                </CardContent>
              </Card>

              <Card>
                <CardHeader title="Keeping history" subheader="Older records are deleted every hour" />
                <CardContent sx={{ pt: 0 }}>
                  <Grid container spacing={2}>
                    <Grid size={{ xs: 12, md: 4 }}>
                      <Controller
                        control={control}
                        name="auditRetentionDays"
                        render={({ field, fieldState }) => (
                          <TextField select label="Audit log" fullWidth disabled={!canEdit} value={field.value ?? 0} onChange={(e) => field.onChange(Number(e.target.value))} error={!!fieldState.error} helperText={fieldState.error?.message ?? 'Who did what, and when'}>
                            {[...AUDIT_CHOICES, ...(AUDIT_CHOICES.some((c) => c.days === field.value) ? [] : [{ days: field.value, label: `${field.value} days` }])].map((c) => (
                              <MenuItem key={c.days} value={c.days}>{c.label}</MenuItem>
                            ))}
                          </TextField>
                        )}
                      />
                    </Grid>
                    <Grid size={{ xs: 12, md: 4 }}>{num('deviceEventRetentionDays', 'TV connection history', 'Online and offline events, remote commands', 'days')}</Grid>
                    <Grid size={{ xs: 12, md: 4 }}>{num('usageRetentionDays', 'Viewing analytics', 'What guests watched and opened', 'days')}</Grid>
                  </Grid>
                </CardContent>
              </Card>

              <Card>
                <CardHeader title="Daily backup" subheader="A copy of the database in the backups folder; manage backups under Backups" />
                <CardContent sx={{ pt: 0 }}>
                  <Grid container spacing={2} sx={{ alignItems: 'flex-start' }}>
                    <Grid size={{ xs: 12, md: 4 }}>
                      <Controller
                        control={control}
                        name="dailyBackup"
                        render={({ field }) => <FormControlLabel control={<Switch checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} disabled={!canEdit} />} label="Back up every day" sx={{ mt: 1 }} />}
                      />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                      <Controller
                        control={control}
                        name="backupHourUtc"
                        render={({ field }) => (
                          <TextField select label="At" fullWidth disabled={!canEdit} value={field.value ?? 0} onChange={(e) => field.onChange(Number(e.target.value))} helperText="Pick a quiet hour">
                            {Array.from({ length: 24 }, (_, h) => <MenuItem key={h} value={h}>{hourLabel(h)}</MenuItem>)}
                          </TextField>
                        )}
                      />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6, md: 4 }}>{num('backupsToKeep', 'Daily backups to keep', 'Older daily backups are deleted; others are kept until you delete them')}</Grid>
                  </Grid>
                </CardContent>
              </Card>

              {message && <Alert severity={message.ok ? 'success' : 'error'} onClose={() => setMessage(null)}>{message.text}</Alert>}
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}>
                <Typography variant="body2" color="text.secondary">
                  {data.updatedAt ? `Last changed ${formatDateTime(data.updatedAt)}${data.updatedBy ? ` by ${data.updatedBy}` : ''}` : 'Using the built-in settings'}
                </Typography>
                {canEdit && (
                  <Stack direction="row" spacing={1}>
                    <Button onClick={() => reset(data.settings)} disabled={!formState.isDirty || save.isPending}>Undo changes</Button>
                    <Button type="submit" variant="contained" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save settings'}</Button>
                  </Stack>
                )}
              </Stack>
            </Stack>
          </form>
        )}
      </QueryState>
    </>
  );
}
