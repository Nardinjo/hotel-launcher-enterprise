import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Box,
  Button,
  Card,
  CardContent,
  CardHeader,
  Chip,
  LinearProgress,
  List,
  ListItem,
  ListItemText,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import ApartmentOutlined from '@mui/icons-material/ApartmentOutlined';
import BedOutlined from '@mui/icons-material/BedOutlined';
import TvOutlined from '@mui/icons-material/TvOutlined';
import NotificationsActiveOutlined from '@mui/icons-material/NotificationsActiveOutlined';
import { BreakdownBars } from '../../components/fleet/BreakdownBars';
import { FleetTrendChart } from '../../components/fleet/FleetTrendChart';
import { SeverityChip } from '../../components/fleet/SeverityChip';
import { StatTile } from '../../components/fleet/StatTile';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useAuditList } from '../../hooks/queries';
import { useAlertList, useBreakdowns, useDashboardSummary, useFleetTrends, useSystemHealth } from '../../hooks/fleetQueries';
import { useFleetRealtime } from '../../hooks/useFleetRealtime';
import { formatRelative, humanizeAction } from '../../utils/format';

const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86_400);
  const h = Math.floor((seconds % 86_400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
}

export function DashboardPage() {
  const { can } = useAuth();
  const [hours, setHours] = useState(24);
  const { connected } = useFleetRealtime();
  const summary = useDashboardSummary();
  const trends = useFleetTrends(hours);
  const breakdowns = useBreakdowns();
  const canMonitor = can('monitoring.read');
  const alerts = useAlertList({ page: 1, pageSize: 6, status: 'active' }, canMonitor);
  const system = useSystemHealth(canMonitor);
  const activity = useAuditList({ page: 1, pageSize: 6, sort: 'occurredAt', order: 'desc' }, can('audit.read'));
  const s = summary.data;

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={connected ? 'Live: updates as TVs report in.' : 'Reconnecting to live updates…'}
      />
      <QueryState isLoading={summary.isLoading} error={summary.error} onRetry={() => void summary.refetch()}>
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: 'repeat(4, 1fr)' }, mb: 2 }}>
          <StatTile
            label="TVs online"
            value={s ? `${s.devices.online + s.devices.warning} / ${s.devices.total}` : undefined}
            icon={<TvOutlined fontSize="small" />}
            to="/fleet/devices"
            hint={
              s && (
                <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                  <Chip size="small" color="success" variant="outlined" label={`${s.devices.online} online`} />
                  {s.devices.warning > 0 && <Chip size="small" color="warning" variant="outlined" label={`${s.devices.warning} warning`} />}
                  <Chip size="small" variant="outlined" label={`${s.devices.offline} offline`} />
                </Stack>
              )
            }
          />
          <StatTile
            label="Occupancy"
            value={s ? `${pct(s.rooms.occupied, s.rooms.total)}%` : undefined}
            icon={<BedOutlined fontSize="small" />}
            hint={s && <Typography variant="caption" color="text.secondary">{s.rooms.occupied} of {s.rooms.total} rooms occupied{s.rooms.outOfService ? ` · ${s.rooms.outOfService} out of service` : ''}</Typography>}
          />
          <StatTile
            label="Hotels"
            value={s?.hotels.total}
            icon={<ApartmentOutlined fontSize="small" />}
            to="/fleet/hotels"
            hint={s && <Typography variant="caption" color="text.secondary">{s.hotels.active} active · {s.devices.unassigned} TVs not assigned to a room</Typography>}
          />
          <StatTile
            label="Open alerts"
            value={s?.alerts.open}
            icon={<NotificationsActiveOutlined fontSize="small" />}
            to={canMonitor ? '/fleet/alerts' : undefined}
            hint={s && (s.alerts.critical ? <Chip size="small" color="error" variant="outlined" label={`${s.alerts.critical} critical`} /> : <Typography variant="caption" color="text.secondary">No critical alerts</Typography>)}
          />
        </Box>
      </QueryState>

      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: '2fr 1fr' }, mb: 2 }}>
        <Card>
          <CardHeader
            title="TV status over time"
            action={
              <ToggleButtonGroup size="small" exclusive value={hours} onChange={(_e, v: number | null) => v && setHours(v)} aria-label="Time range">
                <ToggleButton value={6}>6h</ToggleButton>
                <ToggleButton value={24}>24h</ToggleButton>
                <ToggleButton value={168}>7d</ToggleButton>
              </ToggleButtonGroup>
            }
          />
          <CardContent sx={{ pt: 0 }}>
            <QueryState isLoading={trends.isLoading} error={trends.error}>
              {trends.data && trends.data.length > 1 ? (
                <FleetTrendChart data={trends.data} hours={hours} />
              ) : (
                <Typography variant="body2" color="text.secondary" sx={{ py: 8, textAlign: 'center' }}>
                  The chart fills in as the platform records fleet status every 5 minutes.
                </Typography>
              )}
            </QueryState>
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Active alerts" action={canMonitor && <Button size="small" component={RouterLink} to="/fleet/alerts">View all</Button>} />
          <CardContent sx={{ pt: 0 }}>
            {!canMonitor ? (
              <Typography variant="body2" color="text.secondary">Your role does not include monitoring.</Typography>
            ) : (
              <QueryState isLoading={alerts.isLoading} error={alerts.error}>
                {alerts.data?.data.length ? (
                  <List dense disablePadding>
                    {alerts.data.data.map((a) => (
                      <ListItem key={a.id} disableGutters divider>
                        <ListItemText
                          primary={a.message}
                          secondary={`${a.deviceName ?? 'Platform'}${a.hotelName ? ` · ${a.hotelName}` : ''} · ${formatRelative(a.raisedAt)}`}
                        />
                        <SeverityChip severity={a.severity} />
                      </ListItem>
                    ))}
                  </List>
                ) : (
                  <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>No active alerts.</Typography>
                )}
              </QueryState>
            )}
          </CardContent>
        </Card>
      </Box>

      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr', xl: 'repeat(3, 1fr)' }, mb: 2 }}>
        <Card>
          <CardHeader title="TV brands" />
          <CardContent sx={{ pt: 0 }}>
            <QueryState isLoading={breakdowns.isLoading} error={breakdowns.error}>
              <BreakdownBars items={breakdowns.data?.brands ?? []} emptyText="No TVs enrolled yet" />
            </QueryState>
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Launcher versions" />
          <CardContent sx={{ pt: 0 }}>
            <QueryState isLoading={breakdowns.isLoading} error={breakdowns.error}>
              <BreakdownBars items={breakdowns.data?.launcherVersions ?? []} emptyText="No TVs enrolled yet" />
            </QueryState>
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Android versions" />
          <CardContent sx={{ pt: 0 }}>
            <QueryState isLoading={breakdowns.isLoading} error={breakdowns.error}>
              <BreakdownBars items={(breakdowns.data?.androidVersions ?? []).map((i) => ({ ...i, label: i.label === 'Unknown' ? i.label : `Android ${i.label}` }))} emptyText="No TVs enrolled yet" />
            </QueryState>
          </CardContent>
        </Card>
      </Box>

      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' } }}>
        {can('audit.read') && (
          <Card>
            <CardHeader title="Recent activity" action={<Button size="small" component={RouterLink} to="/admin/audit">Audit log</Button>} />
            <CardContent sx={{ pt: 0 }}>
              <QueryState isLoading={activity.isLoading} error={activity.error}>
                <List dense disablePadding>
                  {activity.data?.data.map((e) => (
                    <ListItem key={e.id} disableGutters divider>
                      <ListItemText primary={humanizeAction(e.action)} secondary={`${e.actorEmail ?? 'system'} · ${formatRelative(e.occurredAt)}`} />
                      {e.outcome === 'failure' && <Chip size="small" color="error" variant="outlined" label="failed" />}
                    </ListItem>
                  ))}
                </List>
              </QueryState>
            </CardContent>
          </Card>
        )}
        {canMonitor && (
          <Card>
            <CardHeader title="System health" />
            <CardContent sx={{ pt: 0 }}>
              <QueryState isLoading={system.isLoading} error={system.error}>
                {system.data && (
                  <Stack spacing={1.5}>
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                      <Chip size="small" variant="outlined" color={system.data.status === 'ok' ? 'success' : 'error'} label={system.data.status === 'ok' ? 'All systems operational' : 'Degraded'} />
                      <Typography variant="caption" color="text.secondary">API v{system.data.version} · Node {system.data.nodeVersion} · up {formatUptime(system.data.uptimeSeconds)}</Typography>
                    </Stack>
                    <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
                      <Box>
                        <Typography variant="caption" color="text.secondary">Database ({system.data.database.client})</Typography>
                        <Typography variant="body2">{system.data.database.status === 'up' ? `${system.data.database.latencyMs} ms` : 'Unreachable'}</Typography>
                      </Box>
                      <Box>
                        <Typography variant="caption" color="text.secondary">Live connections</Typography>
                        <Typography variant="body2">{system.data.realtime.deviceClients} TVs · {system.data.realtime.adminClients} admins</Typography>
                      </Box>
                      <Box>
                        <Typography variant="caption" color="text.secondary">API memory</Typography>
                        <Typography variant="body2">{system.data.memory.rssMb} MB</Typography>
                      </Box>
                      <Box>
                        <Typography variant="caption" color="text.secondary">Load average (1m)</Typography>
                        <Typography variant="body2">{system.data.loadAverage[0]}</Typography>
                      </Box>
                    </Box>
                    {s && s.devices.total > 0 && (
                      <Box>
                        <Typography variant="caption" color="text.secondary">Fleet reachability</Typography>
                        <LinearProgress variant="determinate" value={pct(s.devices.online + s.devices.warning, s.devices.total)} sx={{ height: 8, borderRadius: 4, mt: 0.5 }} color="success" aria-label="Share of TVs reachable" />
                        <Typography variant="caption">{pct(s.devices.online + s.devices.warning, s.devices.total)}% of TVs reachable</Typography>
                      </Box>
                    )}
                  </Stack>
                )}
              </QueryState>
            </CardContent>
          </Card>
        )}
      </Box>
    </>
  );
}
