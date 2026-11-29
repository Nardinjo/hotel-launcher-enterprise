import { useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  Grid,
  ListItemText,
  Menu,
  MenuItem,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import FileDownloadOutlined from '@mui/icons-material/FileDownloadOutlined';
import ArrowUpwardRounded from '@mui/icons-material/ArrowUpwardRounded';
import ArrowDownwardRounded from '@mui/icons-material/ArrowDownwardRounded';
import { ANALYTICS_RANGE_MAX_DAYS, daysBetween, type AnalyticsExport, type AnalyticsParams, type AnalyticsReport } from '@hle/shared';
import { analyticsApi } from '../../api/analytics';
import { errorMessage } from '../../api/client';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { StatTile } from '../../components/fleet/StatTile';
import { useAuth } from '../../context/AuthContext';
import { useAnalyticsReport } from '../../hooks/analyticsQueries';
import { useHotelOptions } from '../../hooks/fleetQueries';
import { PERIODS, change, formatCount, formatPercent, formatViewing, lastDays, longDayLabel } from '../../utils/analytics';
import { DailyViewingChart, HourlyChart, OccupancyChart } from './AnalyticsCharts';
import { AppTable, ChannelTable, DailyTable } from './UsageTables';

const EXPORTS: { report: AnalyticsExport; label: string; help: string }[] = [
  { report: 'daily', label: 'Daily figures', help: 'Viewing, launches, active TVs and occupancy per day' },
  { report: 'channels', label: 'All channels', help: 'Viewing per channel' },
  { report: 'apps', label: 'All apps', help: 'Launches per app' },
];

/** "+12% vs previous 30 days", in text colour: an arrow and the sign say the direction. */
function Change({ now, before, days }: { now: number | null; before: number | null; days: number }) {
  const pct = change(now, before);
  if (pct === null) return <Typography variant="body2" color="text.secondary">No earlier {days} days to compare</Typography>;
  const Icon = pct >= 0 ? ArrowUpwardRounded : ArrowDownwardRounded;
  return (
    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', color: 'text.secondary' }}>
      <Icon sx={{ fontSize: 16 }} aria-hidden />
      <Typography variant="body2">{pct > 0 ? '+' : ''}{pct}% vs previous {days} days</Typography>
    </Stack>
  );
}

const Hint = ({ children }: { children: string }) => <Typography variant="body2" color="text.secondary">{children}</Typography>;

function Kpis({ r }: { r: AnalyticsReport }) {
  const t = r.totals;
  const p = r.previous;
  /** Average daily viewing of a TV that was used in the period. */
  const perTvDay = (seconds: number, tvs: number) => (tvs ? seconds / tvs / r.days : null);
  const readRate = (read: number, delivered: number) => (delivered ? Math.round((read / delivered) * 1000) / 10 : null);
  const tiles = [
    { label: 'Live TV watched', value: formatViewing(t.viewingSeconds), hint: <Change now={t.viewingSeconds} before={p.viewingSeconds} days={r.days} /> },
    { label: 'Active TVs', value: formatCount(t.activeTvs), hint: <Hint>{`of ${formatCount(r.tvs)} TVs used for TV or apps`}</Hint> },
    { label: 'App launches', value: formatCount(t.appLaunches), hint: <Change now={t.appLaunches} before={p.appLaunches} days={r.days} /> },
    { label: 'Occupancy', value: formatPercent(t.occupancyPercent), hint: <Hint>{`${formatCount(t.roomNights)} room nights of ${formatCount(r.rooms * r.days)}`}</Hint> },
    {
      label: 'Viewing per TV a day',
      value: (() => { const s = perTvDay(t.viewingSeconds, t.activeTvs); return s === null ? '—' : formatViewing(s); })(),
      hint: <Change now={perTvDay(t.viewingSeconds, t.activeTvs)} before={perTvDay(p.viewingSeconds, p.activeTvs)} days={r.days} />,
    },
    {
      label: 'Messages read',
      value: formatPercent(readRate(t.messagesRead, t.messagesDelivered)),
      hint: <Hint>{t.messagesDelivered ? `${formatCount(t.messagesRead)} of ${formatCount(t.messagesDelivered)} delivered` : 'No messages delivered'}</Hint>,
    },
  ];
  return (
    <Grid container spacing={2}>
      {tiles.map((tile) => <Grid key={tile.label} size={{ xs: 6, md: 4, xl: 2 }}><StatTile label={tile.label} value={tile.value} hint={tile.hint} /></Grid>)}
    </Grid>
  );
}

type Period = number | 'custom';

export function AnalyticsPage() {
  const { can } = useAuth();
  const hotels = useHotelOptions();
  const [hotelId, setHotelId] = useState('');
  const [period, setPeriod] = useState<Period>(30);
  const [custom, setCustom] = useState(() => lastDays(30));
  const [dailyView, setDailyView] = useState<'chart' | 'table'>('chart');
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const timezone = hotels.data?.data.find((h) => h.id === hotelId)?.timezone;
  const range = useMemo(() => (period === 'custom' ? custom : lastDays(period, timezone)), [period, custom, timezone]);
  const rangeError =
    range.from > range.to ? 'The last day comes before the first.'
      : daysBetween(range.from, range.to) > ANALYTICS_RANGE_MAX_DAYS ? `Pick at most ${ANALYTICS_RANGE_MAX_DAYS} days.`
        : null;
  const params: AnalyticsParams = { ...range, ...(hotelId ? { hotelId } : {}) };
  const report = useAnalyticsReport(params, !rangeError);
  const r = report.data;

  const download = async (kind: AnalyticsExport) => {
    setMenu(null);
    setExporting(true);
    setExportError(null);
    try {
      await analyticsApi.download(params, kind);
    } catch (err) {
      setExportError(errorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Analytics"
        subtitle="What guests watch and open on the TVs, next to occupancy and guest messages. Days and hours follow each hotel's clock."
        actions={can('analytics.export') && (
          <>
            <Button variant="outlined" startIcon={<FileDownloadOutlined />} disabled={exporting || !!rangeError} onClick={(e) => setMenu(e.currentTarget)} aria-haspopup="menu">
              {exporting ? 'Exporting…' : 'Export CSV'}
            </Button>
            <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
              {EXPORTS.map((x) => (
                <MenuItem key={x.report} onClick={() => void download(x.report)}>
                  <ListItemText primary={x.label} secondary={x.help} />
                </MenuItem>
              ))}
            </Menu>
          </>
        )}
      />

      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} useFlexGap sx={{ mb: 2, flexWrap: 'wrap' }}>
        <TextField select size="small" label="Hotel" value={hotelId} onChange={(e) => setHotelId(e.target.value)} sx={{ minWidth: 220 }} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
          <MenuItem value="">All hotels</MenuItem>
          {hotels.data?.data.map((h) => <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>)}
        </TextField>
        <TextField
          select
          size="small"
          label="Period"
          value={period}
          onChange={(e) => {
            const v = e.target.value === 'custom' ? 'custom' : Number(e.target.value);
            if (v === 'custom') setCustom(range);
            setPeriod(v);
          }}
          sx={{ minWidth: 170 }}
        >
          {PERIODS.map((p) => <MenuItem key={p.days} value={p.days}>{p.label}</MenuItem>)}
          <MenuItem value="custom">Custom dates</MenuItem>
        </TextField>
        {period === 'custom' && (
          <>
            <TextField size="small" type="date" label="From" value={custom.from} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, from: e.target.value }))} slotProps={{ inputLabel: { shrink: true } }} />
            <TextField size="small" type="date" label="To" value={custom.to} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, to: e.target.value }))} slotProps={{ inputLabel: { shrink: true } }} error={!!rangeError} helperText={rangeError} />
          </>
        )}
      </Stack>
      {exportError && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setExportError(null)}>{exportError}</Alert>}

      {rangeError ? (
        <Alert severity="warning">{rangeError}</Alert>
      ) : (
        <QueryState isLoading={report.isLoading} error={report.error} onRetry={() => void report.refetch()}>
          {r && (
            <Stack spacing={2}>
              <Typography variant="body2" color="text.secondary">
                {longDayLabel(r.from)} to {longDayLabel(r.to)} · {formatCount(r.rooms)} rooms · {formatCount(r.tvs)} TVs
              </Typography>
              <Kpis r={r} />

              <Grid container spacing={2}>
                <Grid size={{ xs: 12, lg: 7 }}>
                  <Card sx={{ height: '100%' }}>
                    <CardHeader
                      title="Live TV watched per day"
                      subheader="Hours of viewing on all TVs"
                      action={
                        <ToggleButtonGroup size="small" exclusive value={dailyView} onChange={(_e, v: 'chart' | 'table' | null) => v && setDailyView(v)} aria-label="Show as">
                          <ToggleButton value="chart">Chart</ToggleButton>
                          <ToggleButton value="table">Table</ToggleButton>
                        </ToggleButtonGroup>
                      }
                    />
                    <CardContent sx={{ pt: 0 }}>{dailyView === 'chart' ? <DailyViewingChart daily={r.daily} /> : <DailyTable daily={r.daily} />}</CardContent>
                  </Card>
                </Grid>
                <Grid size={{ xs: 12, lg: 5 }}>
                  <Card sx={{ height: '100%' }}>
                    <CardHeader title="Occupancy" subheader="Rooms with a guest each night" />
                    <CardContent sx={{ pt: 0 }}><OccupancyChart daily={r.daily} rooms={r.rooms} /></CardContent>
                  </Card>
                </Grid>
              </Grid>

              <Card>
                <CardHeader title="When guests watch" subheader="Viewing by hour of the day, over the whole period" />
                <CardContent sx={{ pt: 0 }}><HourlyChart hourly={r.hourly} days={r.days} /></CardContent>
              </Card>

              <Grid container spacing={2}>
                <Grid size={{ xs: 12, lg: 7 }}>
                  <Card sx={{ height: '100%' }}>
                    <CardHeader title="Most watched channels" subheader="By viewing time" />
                    <ChannelTable channels={r.channels} />
                  </Card>
                </Grid>
                <Grid size={{ xs: 12, lg: 5 }}>
                  <Card sx={{ height: '100%' }}>
                    <CardHeader title="Most opened apps" subheader="Opened from the home screen" />
                    <AppTable apps={r.apps} />
                  </Card>
                </Grid>
              </Grid>
            </Stack>
          )}
        </QueryState>
      )}
    </>
  );
}
