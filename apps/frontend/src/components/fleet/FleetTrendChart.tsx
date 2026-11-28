import { Box, Stack, Typography } from '@mui/material';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts';
import type { NameType, ValueType } from 'recharts/types/component/DefaultTooltipContent';
import type { FleetTrendPoint } from '@hle/shared';
import { useChartColors } from '../../utils/chartTheme';

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: '2-digit' });

const SERIES = [
  { key: 'online', label: 'Online' },
  { key: 'warning', label: 'Warning' },
  { key: 'offline', label: 'Offline' },
] as const;

function TrendTooltip({ active, payload, label }: TooltipContentProps<ValueType, NameType>) {
  if (!active || !payload?.length) return null;
  return (
    <Box sx={{ bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: 1, px: 1.5, py: 1, boxShadow: 2 }}>
      <Typography variant="caption" color="text.secondary">{new Date(label as string).toLocaleString()}</Typography>
      {payload.map((p) => (
        <Stack key={String(p.dataKey)} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Box sx={{ width: 10, height: 2, bgcolor: p.color }} />
          <Typography variant="body2" sx={{ flex: 1 }}>{SERIES.find((s) => s.key === p.dataKey)?.label}</Typography>
          <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{p.value}</Typography>
        </Stack>
      ))}
    </Box>
  );
}

/** TVs online / warning / offline over time. Status colours always appear with their labels. */
export function FleetTrendChart({ data, hours }: { data: FleetTrendPoint[]; hours: number }) {
  const c = useChartColors();
  const colors = { online: c.online, warning: c.warning, offline: c.offline };
  const fmt = hours > 48 ? dayFmt : timeFmt;
  return (
    <Box>
      <Stack direction="row" spacing={2} sx={{ mb: 1 }} role="list" aria-label="Legend">
        {SERIES.map((s) => (
          <Stack key={s.key} direction="row" spacing={0.75} sx={{ alignItems: 'center' }} role="listitem">
            <Box sx={{ width: 14, height: 2, bgcolor: colors[s.key], borderRadius: 1 }} />
            <Typography variant="caption" color="text.secondary">{s.label}</Typography>
          </Stack>
        ))}
      </Stack>
      <Box sx={{ height: 260 }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
            <CartesianGrid stroke={c.grid} vertical={false} />
            <XAxis dataKey="at" tickFormatter={(v: string) => fmt.format(new Date(v))} stroke={c.axis} tick={{ fontSize: 12 }} tickLine={false} axisLine={false} minTickGap={32} />
            <YAxis allowDecimals={false} stroke={c.axis} tick={{ fontSize: 12 }} tickLine={false} axisLine={false} />
            <Tooltip content={TrendTooltip} cursor={{ stroke: c.axis, strokeDasharray: '3 3' }} />
            {SERIES.map((s) => (
              <Line key={s.key} type="monotone" dataKey={s.key} stroke={colors[s.key]} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2 }} isAnimationActive={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </Box>
    </Box>
  );
}
