import type { ReactNode } from 'react';
import { Card, CardContent, Grid, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import ApartmentOutlined from '@mui/icons-material/ApartmentOutlined';
import KeyOutlined from '@mui/icons-material/KeyOutlined';
import PeopleOutlined from '@mui/icons-material/PeopleOutlined';
import TvOutlined from '@mui/icons-material/TvOutlined';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { StatTile } from '../../components/fleet/StatTile';
import { useAuth } from '../../context/AuthContext';
import { useSystemInfo } from '../../hooks/adminQueries';
import { formatBytes, formatDateTime, formatRelative } from '../../utils/format';
import { BackgroundJobsCard } from './BackgroundJobsCard';

function Facts({ title, rows }: { title: string; rows: [string, ReactNode][] }) {
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent>
        <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>{title}</Typography>
        <Stack component="dl" spacing={1} sx={{ m: 0 }}>
          {rows.map(([label, value]) => (
            <Stack key={label} direction="row" spacing={2} sx={{ justifyContent: 'space-between' }}>
              <Typography component="dt" variant="body2" color="text.secondary">{label}</Typography>
              <Typography component="dd" variant="body2" sx={{ m: 0, textAlign: 'right', wordBreak: 'break-word' }}>{value}</Typography>
            </Stack>
          ))}
        </Stack>
      </CardContent>
    </Card>
  );
}

export function SystemPage() {
  const { can } = useAuth();
  const info = useSystemInfo();
  const s = info.data;

  return (
    <>
      <PageHeader title="System status" subtitle="The server, its database and storage. Refreshes every 30 seconds." />
      <QueryState isLoading={info.isLoading} error={info.error} onRetry={() => void info.refetch()}>
        {s && (
          <Stack spacing={3}>
            <Grid container spacing={2}>
              <Grid size={{ xs: 6, md: 3 }}>
                <StatTile label="Hotels" value={s.counts.hotels} hint={`${s.counts.rooms.toLocaleString()} rooms`} icon={<ApartmentOutlined />} to={can('hotels.read') ? '/fleet/hotels' : undefined} />
              </Grid>
              <Grid size={{ xs: 6, md: 3 }}>
                <StatTile label="TVs online" value={`${s.counts.tvsOnline} of ${s.counts.tvs}`} icon={<TvOutlined />} to={can('devices.read') ? '/fleet/devices' : undefined} />
              </Grid>
              <Grid size={{ xs: 6, md: 3 }}>
                <StatTile label="Active users" value={s.counts.activeUsers} hint={`${s.counts.activeSessions} signed in now`} icon={<PeopleOutlined />} to={can('users.read') ? '/admin/users' : undefined} />
              </Grid>
              <Grid size={{ xs: 6, md: 3 }}>
                <StatTile label="Active API keys" value={s.counts.activeApiKeys} icon={<KeyOutlined />} to={can('apikeys.manage') ? '/admin/api-keys' : undefined} />
              </Grid>
            </Grid>
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, md: 6 }}>
                <Facts
                  title="Server"
                  rows={[
                    ['Platform version', s.version],
                    ['Node.js', s.nodeVersion],
                    ['Operating system', s.platform],
                    ['Running since', `${formatDateTime(s.startedAt)} (${formatRelative(s.startedAt)})`],
                    ['Server time', formatDateTime(s.serverTime)],
                    ['TVs connected live', s.realtime.tvsConnected.toLocaleString()],
                    ['Web admins connected live', s.realtime.adminClients.toLocaleString()],
                  ]}
                />
              </Grid>
              <Grid size={{ xs: 12, md: 6 }}>
                <Facts
                  title="Database"
                  rows={[
                    ['Type', s.database.client === 'postgres' ? 'PostgreSQL' : 'SQLite'],
                    ['Schema version', s.database.schemaVersion],
                    ['Migrations applied', s.database.migrations],
                    ['Tables', s.database.tables],
                    ['Rows', s.database.rows.toLocaleString()],
                  ]}
                />
              </Grid>
              <Grid size={{ xs: 12, md: 6 }}>
                <Facts
                  title="Backups"
                  rows={[
                    ['Backups kept', s.backups.count],
                    ['Newest', s.backups.lastAt ? formatDateTime(s.backups.lastAt) : 'None yet'],
                    ['Last daily backup', s.backups.lastScheduledAt ? formatDateTime(s.backups.lastScheduledAt) : 'None yet'],
                    ['Next daily backup', s.backups.dailyBackup && s.backups.nextScheduledAt ? formatDateTime(s.backups.nextScheduledAt) : 'Daily backups are off'],
                  ]}
                />
              </Grid>
              <Grid size={{ xs: 12, md: 6 }}>
                <Card sx={{ height: '100%' }}>
                  <CardContent>
                    <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>Storage</Typography>
                    <Table size="small" aria-label="Storage">
                      <TableHead>
                        <TableRow>
                          <TableCell>Folder</TableCell>
                          <TableCell align="right">Files</TableCell>
                          <TableCell align="right">Size</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {s.storage.map((f) => (
                          <TableRow key={f.label}>
                            <TableCell>
                              <Typography variant="body2">{f.label}</Typography>
                              <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>{f.path}</Typography>
                            </TableCell>
                            <TableCell align="right">{f.files.toLocaleString()}</TableCell>
                            <TableCell align="right">{formatBytes(f.bytes)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>
              </Grid>
            </Grid>
            <BackgroundJobsCard summary={s.jobs} />
          </Stack>
        )}
      </QueryState>
    </>
  );
}
