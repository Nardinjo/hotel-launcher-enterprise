import type { ReactNode } from 'react';
import { Box, Stack, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts';
import type { NameType, ValueType } from 'recharts/types/component/DefaultTooltipContent';
import type { AnalyticsDay, AnalyticsHour } from '@hle/shared';
import { useChartColors } from '../../utils/chartTheme';
import { dayLabel, formatCount, formatPercent, formatViewing, hourLabel, hoursOf, longDayLabel } from '../../utils/analytics';

const AXIS = { tick: { fontSize: 12 }, tickLine: false, axisLine: false } as const;
const MARGIN = { top: 8, right: 12, bottom: 0, left: -8 };

function TipBox({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <Box sx={{ bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: 1, px: 1.5, py: 1, boxShadow: 2, minWidth: 160 }}>
      <Typography variant="caption" color="text.secondary">{title}</Typography>
      {rows.map(([label, value]) => (
        <Stack key={label} direction="row" spacing={2} sx={{ justifyContent: 'space-between' }}>
          <Typography variant="body2">{label}</Typography>
          <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{value}</Typography>
        </Stack>
      ))}
    </Box>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <Typography variant="body2" color="text.secondary" sx={{ py: 8, textAlign: 'center' }}>{children}</Typography>;
}

type DayPoint = AnalyticsDay & { hours: number };

function DayTip({ active, payload }: TooltipContentProps<ValueType, NameType>) {
  const d = payload?.[0]?.payload as DayPoint | undefined;
  if (!active || !d) return null;
  return (
    <TipBox
      title={longDayLabel(d.date)}
      rows={[
        ['Viewing', formatViewing(d.viewingSeconds)],
        ['Active TVs', formatCount(d.activeTvs)],
        ['App launches', formatCount(d.appLaunches)],
      ]}
    />
  );
}

/** Hours of live TV watched per day. */
export function DailyViewingChart({ daily }: { daily: AnalyticsDay[] }) {
  const c = useChartColors();
  const surface = useTheme().palette.background.paper;
  const data: DayPoint[] = daily.map((d) => ({ ...d, hours: hoursOf(d.viewingSeconds) }));
  if (data.every((d) => d.viewingSeconds === 0 && d.appLaunches === 0)) return <Empty>No viewing recorded in this period.</Empty>;
  return (
    <Box sx={{ height: 260 }} role="img" aria-label="Viewing hours per day; the table view lists the values">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={MARGIN} barCategoryGap={data.length > 45 ? 1 : '20%'}>
          <CartesianGrid stroke={c.grid} vertical={false} />
          <XAxis dataKey="date" tickFormatter={dayLabel} stroke={c.axis} {...AXIS} minTickGap={20} />
          <YAxis stroke={c.axis} {...AXIS} tickFormatter={(v: number) => `${v} h`} width={56} />
          <Tooltip content={DayTip} cursor={{ fill: c.grid, opacity: 0.5 }} />
          <Bar dataKey="hours" fill={c.series1} stroke={surface} strokeWidth={data.length > 45 ? 0 : 1} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </Box>
  );
}

function OccupancyTip({ active, payload }: TooltipContentProps<ValueType, NameType>) {
  const d = payload?.[0]?.payload as AnalyticsDay | undefined;
  if (!active || !d) return null;
  return <TipBox title={longDayLabel(d.date)} rows={[['Occupancy', formatPercent(d.occupancyPercent)], ['Rooms with a guest', formatCount(d.occupiedRooms)]]} />;
}

/** Share of rooms with a guest each night. */
export function OccupancyChart({ daily, rooms }: { daily: AnalyticsDay[]; rooms: number }) {
  const c = useChartColors();
  const surface = useTheme().palette.background.paper;
  if (!rooms) return <Empty>Add rooms to see occupancy.</Empty>;
  return (
    <Box sx={{ height: 260 }} role="img" aria-label="Occupancy per day; the table view lists the values">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={daily} margin={MARGIN}>
          <CartesianGrid stroke={c.grid} vertical={false} />
          <XAxis dataKey="date" tickFormatter={dayLabel} stroke={c.axis} {...AXIS} minTickGap={20} />
          <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(v: number) => `${v}%`} stroke={c.axis} {...AXIS} width={56} />
          <Tooltip content={OccupancyTip} cursor={{ stroke: c.axis, strokeDasharray: '3 3' }} />
          <Line type="monotone" dataKey="occupancyPercent" stroke={c.series1} strokeWidth={2} dot={daily.length <= 31 ? { r: 3, strokeWidth: 0, fill: c.series1 } : false} activeDot={{ r: 5, strokeWidth: 2, stroke: surface }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </Box>
  );
}

type HourPoint = AnalyticsHour & { hours: number; perDay: number };

/** Viewing by hour of the hotel's day, summed over the period. */
export function HourlyChart({ hourly, days }: { hourly: AnalyticsHour[]; days: number }) {
  const c = useChartColors();
  const surface = useTheme().palette.background.paper;
  const data: HourPoint[] = hourly.map((h) => ({ ...h, hours: hoursOf(h.viewingSeconds), perDay: h.viewingSeconds / days }));
  if (data.every((h) => h.viewingSeconds === 0)) return <Empty>No viewing recorded in this period.</Empty>;
  const Tip = ({ active, payload }: TooltipContentProps<ValueType, NameType>) => {
    const h = payload?.[0]?.payload as HourPoint | undefined;
    if (!active || !h) return null;
    return <TipBox title={`${hourLabel(h.hour)}–${hourLabel((h.hour + 1) % 24)}`} rows={[['Viewing', formatViewing(h.viewingSeconds)], ['Per day', formatViewing(h.perDay)]]} />;
  };
  return (
    <Box sx={{ height: 220 }} role="img" aria-label="Viewing by hour of the day">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={MARGIN} barCategoryGap="15%">
          <CartesianGrid stroke={c.grid} vertical={false} />
          <XAxis dataKey="hour" tickFormatter={(h: number) => String(h).padStart(2, '0')} stroke={c.axis} {...AXIS} interval={2} />
          <YAxis stroke={c.axis} {...AXIS} tickFormatter={(v: number) => `${v} h`} width={56} />
          <Tooltip content={Tip} cursor={{ fill: c.grid, opacity: 0.5 }} />
          <Bar dataKey="hours" fill={c.series1} stroke={surface} strokeWidth={1} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </Box>
  );
}
