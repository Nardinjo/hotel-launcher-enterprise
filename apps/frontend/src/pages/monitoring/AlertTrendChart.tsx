import { Box, Stack, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts';
import type { NameType, ValueType } from 'recharts/types/component/DefaultTooltipContent';
import type { MonitoringOverview } from '@hle/shared';
import { useChartColors } from '../../utils/chartTheme';

const SERIES = [
  { key: 'critical', label: 'Critical' },
  { key: 'warning', label: 'Warning' },
  { key: 'info', label: 'Info' },
] as const;

const dayFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dayLabel = (day: string) => dayFmt.format(new Date(`${day}T00:00:00Z`));

function DayTooltip({ active, payload, label }: TooltipContentProps<ValueType, NameType>) {
  if (!active || !payload?.length) return null;
  const total = payload.reduce((n, p) => n + Number(p.value ?? 0), 0);
  return (
    <Box sx={{ bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: 1, px: 1.5, py: 1, boxShadow: 2 }}>
      <Typography variant="caption" color="text.secondary">{dayLabel(String(label))} · {total} raised</Typography>
      {[...payload].reverse().map((p) => (
        <Stack key={String(p.dataKey)} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Box sx={{ width: 10, height: 10, borderRadius: 0.5, bgcolor: p.color }} />
          <Typography variant="body2" sx={{ flex: 1 }}>{SERIES.find((s) => s.key === p.dataKey)?.label}</Typography>
          <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{p.value}</Typography>
        </Stack>
      ))}
    </Box>
  );
}

/** Alerts raised per day, stacked by severity. Severity colours always come with the legend's labels. */
export function AlertTrendChart({ trend }: { trend: MonitoringOverview['trend'] }) {
  const c = useChartColors();
  const surface = useTheme().palette.background.paper;
  const colors = { critical: c.critical, warning: c.warning, info: c.offline };
  const empty = trend.every((d) => d.info + d.warning + d.critical === 0);
  return (
    <Box>
      <Stack direction="row" spacing={2} sx={{ mb: 1 }} role="list" aria-label="Legend">
        {SERIES.map((s) => (
          <Stack key={s.key} direction="row" spacing={0.75} sx={{ alignItems: 'center' }} role="listitem">
            <Box sx={{ width: 10, height: 10, bgcolor: colors[s.key], borderRadius: 0.5 }} />
            <Typography variant="caption" color="text.secondary">{s.label}</Typography>
          </Stack>
        ))}
      </Stack>
      {empty ? (
        <Typography variant="body2" color="text.secondary" sx={{ py: 8, textAlign: 'center' }}>No alerts in this period.</Typography>
      ) : (
        <Box sx={{ height: 240 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={trend} margin={{ top: 8, right: 12, bottom: 0, left: -12 }} barCategoryGap="25%">
              <CartesianGrid stroke={c.grid} vertical={false} />
              <XAxis dataKey="day" tickFormatter={dayLabel} stroke={c.axis} tick={{ fontSize: 12 }} tickLine={false} axisLine={false} minTickGap={16} />
              <YAxis allowDecimals={false} stroke={c.axis} tick={{ fontSize: 12 }} tickLine={false} axisLine={false} />
              <Tooltip content={DayTooltip} cursor={{ fill: c.grid, opacity: 0.5 }} />
              {[...SERIES].reverse().map((s, i) => (
                <Bar key={s.key} dataKey={s.key} stackId="alerts" fill={colors[s.key]} stroke={surface} strokeWidth={1} radius={i === SERIES.length - 1 ? [4, 4, 0, 0] : 0} isAnimationActive={false} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </Box>
      )}
    </Box>
  );
}
