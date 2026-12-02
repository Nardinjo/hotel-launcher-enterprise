import { useMemo, useState } from 'react';
import { Box, List, ListItem, ListItemIcon, ListItemText, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import CheckCircleOutlined from '@mui/icons-material/CheckCircleOutlined';
import PowerSettingsNewOutlined from '@mui/icons-material/PowerSettingsNewOutlined';
import QrCode2Outlined from '@mui/icons-material/QrCode2Outlined';
import SwapHorizOutlined from '@mui/icons-material/SwapHorizOutlined';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts';
import type { NameType, ValueType } from 'recharts/types/component/DefaultTooltipContent';
import { ALERT_RULE_DEFAULTS, type DeviceEvent, type DeviceMetricSample } from '@hle/shared';
import { QueryState } from '../../components/QueryState';
import { useDeviceHistory } from '../../hooks/fleetQueries';
import { useChartColors } from '../../utils/chartTheme';
import { formatDateTime } from '../../utils/format';

const RANGES = [
  { hours: 24, label: '24 hours' },
  { hours: 24 * 7, label: '7 days' },
] as const;

/** Samples are taken every 5 minutes; a longer gap means the TV was off, so the line breaks there. */
const SAMPLE_MS = 5 * 60_000;

type MetricKey = 'cpuPercent' | 'memoryUsedPercent' | 'temperatureC' | 'wifiRssi';
interface Point { at: number; value: number | null }

const METRICS: { key: MetricKey; title: string; unit: string; domain: [number | 'auto', number | 'auto']; warnAt?: number }[] = [
  { key: 'cpuPercent', title: 'CPU', unit: '%', domain: [0, 100] },
  { key: 'memoryUsedPercent', title: 'Memory used', unit: '%', domain: [0, 100], warnAt: 100 - ALERT_RULE_DEFAULTS.device_low_memory.threshold },
  { key: 'temperatureC', title: 'Temperature', unit: ' °C', domain: ['auto', 'auto'], warnAt: ALERT_RULE_DEFAULTS.device_high_temperature.threshold },
  { key: 'wifiRssi', title: 'Wi-Fi signal', unit: ' dBm', domain: [-100, -20] },
];

/** One metric as points, with a null wherever samples are missing so the line shows the outage. */
export function toSeries(samples: DeviceMetricSample[], key: MetricKey): Point[] {
  const out: Point[] = [];
  let prev: number | null = null;
  for (const s of samples) {
    const at = Date.parse(s.takenAt);
    if (prev !== null && at - prev > 2 * SAMPLE_MS) out.push({ at: prev + SAMPLE_MS, value: null });
    out.push({ at, value: s[key] });
    prev = at;
  }
  return out;
}

const fmtValue = (v: number, unit: string) => `${Math.round(v * 10) / 10}${unit}`;

function MetricChart({ title, unit, data, domain, warnAt, hours }: { title: string; unit: string; data: Point[]; domain: [number | 'auto', number | 'auto']; warnAt?: number; hours: number }) {
  const c = useChartColors();
  const values = data.map((p) => p.value).filter((v): v is number => v !== null);
  const latest = values.at(-1);
  const tick = hours > 48 ? new Intl.DateTimeFormat(undefined, { weekday: 'short' }) : new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

  const ChartTooltip = ({ active, payload }: TooltipContentProps<ValueType, NameType>) => {
    const p = payload?.[0]?.payload as Point | undefined;
    if (!active || !p || p.value === null) return null;
    return (
      <Box sx={{ bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: 1, px: 1.25, py: 0.75, boxShadow: 2 }}>
        <Typography variant="caption" color="text.secondary">{new Date(p.at).toLocaleString()}</Typography>
        <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmtValue(p.value, unit)}</Typography>
      </Box>
    );
  };

  return (
    <Box>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>{title}</Typography>
        <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
          {values.length ? `Now ${latest !== undefined ? fmtValue(latest, unit) : '—'} · peak ${fmtValue(Math.max(...values), unit)}` : 'Not reported'}
        </Typography>
      </Stack>
      {values.length > 0 && (
        <Box sx={{ height: 110 }} role="img" aria-label={`${title} over the last ${hours} hours`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 6, right: 8, bottom: 0, left: -18 }}>
              <CartesianGrid stroke={c.grid} vertical={false} />
              <XAxis dataKey="at" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={(v: number) => tick.format(new Date(v))} stroke={c.axis} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={40} />
              <YAxis domain={domain} stroke={c.axis} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={48} tickCount={3} allowDecimals={false} />
              {warnAt !== undefined && <ReferenceLine y={warnAt} stroke={c.warning} strokeDasharray="4 4" label={{ value: 'Warning', position: 'insideTopRight', fontSize: 10, fill: c.axis }} />}
              <Tooltip content={ChartTooltip} cursor={{ stroke: c.axis, strokeDasharray: '3 3' }} />
              <Line type="monotone" dataKey="value" stroke={c.series1} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2 }} connectNulls={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </Box>
      )}
    </Box>
  );
}

const EVENT_VIEW: Record<DeviceEvent['type'], { label: string; icon: React.ReactElement; color: string }> = {
  online: { label: 'Connected', icon: <CheckCircleOutlined fontSize="small" />, color: 'success.main' },
  offline: { label: 'Disconnected', icon: <PowerSettingsNewOutlined fontSize="small" />, color: 'text.secondary' },
  registered: { label: 'Enrolled', icon: <QrCode2Outlined fontSize="small" />, color: 'primary.main' },
  re_enrolled: { label: 'Enrolled again', icon: <QrCode2Outlined fontSize="small" />, color: 'primary.main' },
  replaced: { label: 'Replaced another TV', icon: <SwapHorizOutlined fontSize="small" />, color: 'primary.main' },
  address_changed: { label: 'New network address', icon: <SwapHorizOutlined fontSize="small" />, color: 'text.secondary' },
};

function eventDetail(e: DeviceEvent): string | null {
  if (e.type === 'address_changed' && e.details) return `${String(e.details.from ?? '?')} → ${String(e.details.to ?? '?')} (the router gave it a new address)`;
  if (e.type === 'replaced' && e.details) return `Took over from ${String(e.details.replacedName ?? 'a TV')}${e.details.replacedModel ? ` (${String(e.details.replacedModel)})` : ''}`;
  return null;
}

export function DeviceHealthHistory({ deviceId }: { deviceId: string }) {
  const [hours, setHours] = useState<number>(24);
  const history = useDeviceHistory(deviceId, hours);
  const h = history.data;
  const series = useMemo(() => Object.fromEntries(METRICS.map((m) => [m.key, toSeries(h?.samples ?? [], m.key)])) as Record<MetricKey, Point[]>, [h]);

  return (
    <Stack spacing={2.5}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
        <Box>
          <Typography variant="caption" color="text.secondary">Connected</Typography>
          <Typography variant="h5" sx={{ fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 }}>
            {h?.availabilityPercent === null || h?.availabilityPercent === undefined ? '—' : `${h.availabilityPercent}%`}
          </Typography>
          <Typography variant="caption" color="text.secondary">of the last {RANGES.find((r) => r.hours === hours)?.label}</Typography>
        </Box>
        <ToggleButtonGroup exclusive size="small" value={hours} onChange={(_e, v: number | null) => v && setHours(v)} aria-label="History range">
          {RANGES.map((r) => <ToggleButton key={r.hours} value={r.hours}>{r.label}</ToggleButton>)}
        </ToggleButtonGroup>
      </Stack>
      <QueryState isLoading={history.isLoading} error={history.error} onRetry={() => void history.refetch()}>
        {h && (
          <Stack spacing={2.5}>
            {h.samples.length === 0 ? (
              <Typography variant="body2" color="text.secondary">No health readings in this period. Readings are kept every 5 minutes while the TV is connected.</Typography>
            ) : (
              METRICS.map((m) => <MetricChart key={m.key} title={m.title} unit={m.unit} data={series[m.key]} domain={m.domain} warnAt={m.warnAt} hours={hours} />)
            )}
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 0.5 }}>Connection log</Typography>
              {h.events.length === 0 ? (
                <Typography variant="body2" color="text.secondary">No connection changes in this period.</Typography>
              ) : (
                <List dense disablePadding>
                  {h.events.map((e) => {
                    const view = EVENT_VIEW[e.type];
                    return (
                      <ListItem key={e.id} disableGutters>
                        <ListItemIcon sx={{ minWidth: 32, color: view.color }}>{view.icon}</ListItemIcon>
                        <ListItemText primary={view.label} secondary={[formatDateTime(e.occurredAt), eventDetail(e)].filter(Boolean).join(' · ')} />
                      </ListItem>
                    );
                  })}
                </List>
              )}
            </Box>
          </Stack>
        )}
      </QueryState>
    </Stack>
  );
}
