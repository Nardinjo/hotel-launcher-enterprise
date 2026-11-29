import type { ReactNode } from 'react';
import { Alert, Box, Button, Card, CardContent, CardHeader, Grid, List, ListItem, ListItemIcon, ListItemText, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import CheckCircleOutline from '@mui/icons-material/CheckCircleOutlined';
import ErrorOutline from '@mui/icons-material/ErrorOutlined';
import KeyOutlined from '@mui/icons-material/KeyOutlined';
import LoginOutlined from '@mui/icons-material/LoginOutlined';
import PhonelinkLockOutlined from '@mui/icons-material/PhonelinkLockOutlined';
import ReportProblemOutlined from '@mui/icons-material/ReportProblemOutlined';
import DevicesOutlined from '@mui/icons-material/DevicesOutlined';
import type { AuditIntegrity, SecurityCheckStatus } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { StatTile } from '../../components/fleet/StatTile';
import { useAuth } from '../../context/AuthContext';
import { useAuditIntegrityCheck, useSecurityOverview } from '../../hooks/securityQueries';
import { formatDateTime } from '../../utils/format';

const STATUS: Record<SecurityCheckStatus, { icon: ReactNode; label: string }> = {
  ok: { icon: <CheckCircleOutline color="success" />, label: 'OK' },
  warning: { icon: <ReportProblemOutlined color="warning" />, label: 'Needs attention' },
  problem: { icon: <ErrorOutline color="error" />, label: 'Problem' },
};

function IntegrityCard({ audit, canCheck }: { audit: AuditIntegrity; canCheck: boolean }) {
  const check = useAuditIntegrityCheck();
  const result = check.data ?? audit;
  return (
    <Card sx={{ height: '100%' }}>
      <CardHeader title="Audit log integrity" subheader="Every entry is sealed into a hash chain; a changed or removed entry breaks it" />
      <CardContent sx={{ pt: 0 }}>
        <Stack spacing={2}>
          {result.ok ? (
            <Alert severity="success" icon={<CheckCircleOutline />}>Intact: {result.sealed.toLocaleString()} entries checked, none changed or removed.</Alert>
          ) : (
            <Alert severity="error">
              Entry #{result.brokenAt!.seq} from {formatDateTime(result.brokenAt!.occurredAt)} {result.brokenAt!.reason === 'changed' ? 'was changed after it was written.' : 'does not follow the one before it: entries were removed.'} Restore a backup or investigate the database.
            </Alert>
          )}
          {result.head && (
            <Box>
              <Typography variant="caption" color="text.secondary">Newest seal (#{result.head.seq}, {formatDateTime(result.head.occurredAt)}). The server log records it too, outside the database.</Typography>
              <Typography sx={{ fontFamily: 'monospace', fontSize: 12, wordBreak: 'break-all' }} aria-label="Newest audit hash">{result.head.hash}</Typography>
            </Box>
          )}
          <Typography variant="caption" color="text.secondary">Checked {formatDateTime(result.checkedAt)}{result.pending ? `; ${result.pending} new entries are sealed within seconds` : ''}.</Typography>
          {check.error && <Alert severity="error">{errorMessage(check.error)}</Alert>}
          {canCheck && <Button variant="outlined" onClick={() => check.mutate()} loading={check.isPending} sx={{ alignSelf: 'flex-start' }}>Check now</Button>}
        </Stack>
      </CardContent>
    </Card>
  );
}

export function SecurityPage() {
  const { can } = useAuth();
  const overview = useSecurityOverview();
  const o = overview.data;
  const problems = o?.checks.filter((c) => c.status !== 'ok').length ?? 0;

  return (
    <>
      <PageHeader title="Security" subtitle="How the platform is protected, and who signs in how." />
      <QueryState isLoading={overview.isLoading} error={overview.error} onRetry={() => void overview.refetch()}>
        {o && (
          <Stack spacing={3}>
            <Grid container spacing={2}>
              <Grid size={{ xs: 6, md: 3 }}>
                <StatTile label="Two-step sign-in" value={`${o.users.withTwoFactor} of ${o.users.active}`} hint={o.users.requireTwoFactor ? 'Required for everyone' : 'Active users with it on'} icon={<PhonelinkLockOutlined />} to={can('users.read') ? '/admin/users' : undefined} />
              </Grid>
              <Grid size={{ xs: 6, md: 3 }}>
                <StatTile label="Failed sign-ins, 24 h" value={o.signIns.failed24h} hint={`${o.signIns.succeeded24h} succeeded, ${o.signIns.lockouts24h} lockouts`} icon={<LoginOutlined />} to={can('audit.read') ? '/admin/audit' : undefined} />
              </Grid>
              <Grid size={{ xs: 6, md: 3 }}>
                <StatTile label="Signed in now" value={o.sessions.active} hint={`${o.users.locked} accounts locked`} icon={<DevicesOutlined />} />
              </Grid>
              <Grid size={{ xs: 6, md: 3 }}>
                <StatTile label="Active API keys" value={o.apiKeys.active} hint={`${o.apiKeys.expiringIn30Days} expire within 30 days`} icon={<KeyOutlined />} to={can('apikeys.manage') ? '/admin/api-keys' : undefined} />
              </Grid>
            </Grid>

            <Card>
              <CardHeader title="Checks" subheader={problems ? `${problems} of ${o.checks.length} need attention` : `All ${o.checks.length} checks pass`} />
              <List disablePadding aria-label="Security checks">
                {o.checks.map((c) => (
                  <ListItem key={c.id} divider sx={{ alignItems: 'flex-start' }}>
                    <ListItemIcon sx={{ mt: 0.5, minWidth: 40 }} aria-label={STATUS[c.status].label}>{STATUS[c.status].icon}</ListItemIcon>
                    <ListItemText
                      primary={<><Box component="span" sx={{ fontWeight: 600 }}>{c.title}</Box>{c.status !== 'ok' && <Typography component="span" variant="caption" color="text.secondary"> · {STATUS[c.status].label}</Typography>}</>}
                      secondary={c.detail}
                    />
                  </ListItem>
                ))}
              </List>
            </Card>

            <Grid container spacing={2}>
              <Grid size={{ xs: 12, md: 6 }}>
                <IntegrityCard audit={o.audit} canCheck={can('audit.read')} />
              </Grid>
              <Grid size={{ xs: 12, md: 6 }}>
                <Stack spacing={2} sx={{ height: '100%' }}>
                  <Card>
                    <CardHeader title="Stored secrets" subheader="Encrypted with AES-256-GCM before they reach the database" />
                    <CardContent sx={{ pt: 0 }}>
                      <Typography variant="body2">
                        {o.encryption.encrypted} encrypted with key <Box component="code" sx={{ fontFamily: 'monospace' }}>{o.encryption.keyId}</Box>
                        {o.encryption.source === 'derived' ? ' (derived from the token key; set DATA_ENCRYPTION_KEY)' : ''}.
                        {o.encryption.oldKey ? ` ${o.encryption.oldKey} still use a previous key and are re-encrypted on the next start.` : ''}
                      </Typography>
                    </CardContent>
                  </Card>
                  <Card sx={{ flex: 1 }}>
                    <CardHeader title="Most failed sign-ins, 24 h" subheader="By network address" />
                    <CardContent sx={{ pt: 0 }}>
                      {o.signIns.topFailedIps.length ? (
                        <Table size="small" aria-label="Failed sign-ins by address">
                          <TableHead><TableRow><TableCell>Address</TableCell><TableCell align="right">Failures</TableCell></TableRow></TableHead>
                          <TableBody>
                            {o.signIns.topFailedIps.map((r) => (
                              <TableRow key={r.ip}><TableCell sx={{ fontFamily: 'monospace' }}>{r.ip}</TableCell><TableCell align="right">{r.failures}</TableCell></TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      ) : (
                        <Typography variant="body2" color="text.secondary">No failed sign-ins.</Typography>
                      )}
                    </CardContent>
                  </Card>
                </Stack>
              </Grid>
            </Grid>
          </Stack>
        )}
      </QueryState>
    </>
  );
}
