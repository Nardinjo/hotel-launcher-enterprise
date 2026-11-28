import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Card,
  CardContent,
  CardHeader,
  Chip,
  Grid,
  List,
  ListItemButton,
  ListItemText,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import BuildOutlined from '@mui/icons-material/BuildOutlined';
import type { HotelHealth } from '@hle/shared';
import { QueryState } from '../../components/QueryState';
import { StatTile } from '../../components/fleet/StatTile';
import { useHotelOptions } from '../../hooks/fleetQueries';
import { useMonitoringOverview } from '../../hooks/monitoringQueries';
import { alertTypeLabel, formatMinutes } from '../../utils/alerts';
import { useChartColors } from '../../utils/chartTheme';
import { formatDateTime } from '../../utils/format';
import { DeviceDetailDrawer } from '../devices/DeviceDetailDrawer';
import { AlertTrendChart } from './AlertTrendChart';

const PERIODS = [7, 14, 30] as const;

/** Online, warning and offline TVs of a hotel as one bar, with the counts written out. */
function HealthBar({ h }: { h: HotelHealth }) {
  const c = useChartColors();
  const parts = [
    { key: 'online', label: 'online', n: h.online, color: c.online },
    { key: 'warning', label: 'warning', n: h.warning, color: c.warning },
    { key: 'offline', label: 'offline', n: h.offline, color: c.offline },
  ].filter((p) => p.n > 0);
  if (!h.total) return <Typography variant="body2" color="text.secondary">No TVs</Typography>;
  return (
    <Box sx={{ minWidth: 180 }}>
      <Box role="img" aria-label={parts.map((p) => `${p.n} ${p.label}`).join(', ')} sx={{ display: 'flex', gap: '2px', height: 8, borderRadius: 1, overflow: 'hidden' }}>
        {parts.map((p) => <Box key={p.key} sx={{ flexGrow: p.n, bgcolor: p.color }} />)}
      </Box>
      <Typography variant="caption" color="text.secondary">{parts.map((p) => `${p.n} ${p.label}`).join(' · ')}</Typography>
    </Box>
  );
}

export function OverviewTab() {
  const [days, setDays] = useState<number>(14);
  const [hotelId, setHotelId] = useState('');
  const [device, setDevice] = useState<string | null>(null);
  const hotels = useHotelOptions();
  const overview = useMonitoringOverview(days, hotelId);
  const navigate = useNavigate();
  const o = overview.data;
  const totals = o?.hotels.reduce((t, h) => ({ tvs: t.tvs + h.total, offline: t.offline + h.offline, alerts: t.alerts + h.activeAlerts, critical: t.critical + h.criticalAlerts }), { tvs: 0, offline: 0, alerts: 0, critical: 0 });
  const raised = o?.trend.reduce((n, d) => n + d.info + d.warning + d.critical, 0);
  const inMaintenance = o?.hotels.filter((h) => h.maintenanceUntil).length;

  return (
    <>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 2 }}>
        <TextField select size="small" label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))} sx={{ minWidth: 160 }}>
          {PERIODS.map((d) => <MenuItem key={d} value={d}>Last {d} days</MenuItem>)}
        </TextField>
        <TextField select size="small" label="Hotel" value={hotelId} onChange={(e) => setHotelId(e.target.value)} sx={{ minWidth: 220 }} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
          <MenuItem value="">All hotels</MenuItem>
          {hotels.data?.data.map((h) => <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>)}
        </TextField>
      </Stack>
      <QueryState isLoading={overview.isLoading} error={overview.error} onRetry={() => void overview.refetch()}>
        {o && totals && (
          <Stack spacing={2}>
            <Grid container spacing={2}>
              <Grid size={{ xs: 6, md: 3 }}><StatTile label="TVs offline" value={totals.offline} hint={<Typography variant="body2" color="text.secondary">of {totals.tvs} TVs</Typography>} to="/fleet/devices" /></Grid>
              <Grid size={{ xs: 6, md: 3 }}><StatTile label="Active alerts" value={totals.alerts} hint={<Typography variant="body2" color={totals.critical ? 'error.main' : 'text.secondary'}>{totals.critical} critical</Typography>} to="/fleet/alerts" /></Grid>
              <Grid size={{ xs: 6, md: 3 }}><StatTile label="Alerts raised" value={raised} hint={<Typography variant="body2" color="text.secondary">in the last {days} days</Typography>} /></Grid>
              <Grid size={{ xs: 6, md: 3 }}><StatTile label="Hotels in maintenance" value={inMaintenance} hint={<Typography variant="body2" color="text.secondary">alerts paused there</Typography>} /></Grid>
            </Grid>

            <Card>
              <CardHeader title="Hotels" subheader="Live state of each hotel's TVs" />
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Hotel</TableCell>
                      <TableCell>TVs</TableCell>
                      <TableCell>Health</TableCell>
                      <TableCell>Active alerts</TableCell>
                      <TableCell>Maintenance</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {o.hotels.map((h) => (
                      <TableRow key={h.hotelId} hover sx={{ cursor: 'pointer' }} onClick={() => void navigate(`/fleet/hotels/${h.hotelId}`)}>
                        <TableCell sx={{ fontWeight: 600 }}>{h.hotelName}</TableCell>
                        <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{h.total}</TableCell>
                        <TableCell><HealthBar h={h} /></TableCell>
                        <TableCell>
                          {h.activeAlerts}
                          {h.criticalAlerts > 0 && <Chip size="small" color="error" variant="outlined" label={`${h.criticalAlerts} critical`} sx={{ ml: 1 }} />}
                        </TableCell>
                        <TableCell>
                          {h.maintenanceUntil ? <Chip size="small" icon={<BuildOutlined />} label={`Until ${formatDateTime(h.maintenanceUntil)}`} /> : '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                    {o.hotels.length === 0 && <TableRow><TableCell colSpan={5} sx={{ py: 4, textAlign: 'center', color: 'text.secondary' }}>No hotels yet.</TableCell></TableRow>}
                  </TableBody>
                </Table>
              </TableContainer>
            </Card>

            <Grid container spacing={2}>
              <Grid size={{ xs: 12, lg: 7 }}>
                <Card sx={{ height: '100%' }}>
                  <CardHeader title="Alerts raised per day" subheader="Days in UTC" />
                  <CardContent sx={{ pt: 0 }}><AlertTrendChart trend={o.trend} /></CardContent>
                </Card>
              </Grid>
              <Grid size={{ xs: 12, lg: 5 }}>
                <Card sx={{ height: '100%' }}>
                  <CardHeader title="TVs with the most alerts" subheader={`Last ${days} days`} />
                  {o.noisiestDevices.length ? (
                    <List dense>
                      {o.noisiestDevices.map((d) => (
                        <ListItemButton key={d.deviceId} onClick={() => setDevice(d.deviceId)}>
                          <ListItemText primary={d.deviceName} secondary={d.hotelName ?? 'No hotel'} />
                          <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{d.alerts} {d.alerts === 1 ? 'alert' : 'alerts'}</Typography>
                        </ListItemButton>
                      ))}
                    </List>
                  ) : (
                    <CardContent><Typography variant="body2" color="text.secondary">No TV raised an alert in this period.</Typography></CardContent>
                  )}
                </Card>
              </Grid>
            </Grid>

            <Card>
              <CardHeader title="Alerts by kind" subheader={`Raised in the last ${days} days, and how long they took to clear`} />
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Kind</TableCell>
                      <TableCell align="right">Active now</TableCell>
                      <TableCell align="right">Raised</TableCell>
                      <TableCell align="right">Typical time to resolve</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {o.byType.map((t) => (
                      <TableRow key={t.type}>
                        <TableCell>{alertTypeLabel(t.type)}</TableCell>
                        <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{t.active}</TableCell>
                        <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{t.raised}</TableCell>
                        <TableCell align="right">{formatMinutes(t.medianMinutesToResolve)}</TableCell>
                      </TableRow>
                    ))}
                    {o.byType.length === 0 && <TableRow><TableCell colSpan={4} sx={{ py: 4, textAlign: 'center', color: 'text.secondary' }}>No alerts in this period.</TableCell></TableRow>}
                  </TableBody>
                </Table>
              </TableContainer>
            </Card>
          </Stack>
        )}
      </QueryState>
      <DeviceDetailDrawer deviceId={device} onClose={() => setDevice(null)} />
    </>
  );
}
