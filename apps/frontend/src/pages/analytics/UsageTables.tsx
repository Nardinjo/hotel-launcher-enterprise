import { Box, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import type { AnalyticsApp, AnalyticsChannel, AnalyticsDay } from '@hle/shared';
import { useChartColors } from '../../utils/chartTheme';
import { formatCount, formatPercent, formatViewing, longDayLabel } from '../../utils/analytics';

const num = { fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } as const;

/** A bar scaled to the largest row, beside the number it shows; the number carries the value. */
function ShareBar({ value, max, label }: { value: number; max: number; label: string }) {
  const c = useChartColors();
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: { xs: 0, sm: 120 } }}>
      {/* On a phone the number alone fits; the bar comes back on wider screens. */}
      <Box sx={{ flex: 1, height: 8, display: { xs: 'none', sm: 'block' } }} aria-hidden>
        <Box sx={{ height: 8, borderRadius: '0 4px 4px 0', bgcolor: c.series1, width: `${max ? (value / max) * 100 : 0}%`, minWidth: value ? 4 : 0 }} />
      </Box>
      <Typography variant="body2" sx={{ ...num, minWidth: 48, textAlign: 'right' }}>{label}</Typography>
    </Box>
  );
}

function EmptyRow({ cols, text }: { cols: number; text: string }) {
  return <TableRow><TableCell colSpan={cols} sx={{ py: 4, textAlign: 'center', color: 'text.secondary' }}>{text}</TableCell></TableRow>;
}

export function ChannelTable({ channels }: { channels: AnalyticsChannel[] }) {
  const max = Math.max(0, ...channels.map((c) => c.sharePercent));
  return (
    <TableContainer>
      <Table size="small" aria-label="Most watched channels">
        <TableHead>
          <TableRow>
            <TableCell>Channel</TableCell>
            <TableCell align="right">Viewing</TableCell>
            <TableCell align="right" sx={{ display: { xs: 'none', sm: 'table-cell' } }}>Sessions</TableCell>
            <TableCell align="right" sx={{ display: { xs: 'none', sm: 'table-cell' } }}>TVs</TableCell>
            <TableCell sx={{ width: { sm: '32%' } }} align="right">Share</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {channels.map((c) => (
            <TableRow key={c.label}>
              <TableCell sx={{ fontWeight: 500, maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={c.label}>{c.label}</TableCell>
              <TableCell align="right" sx={num}>{formatViewing(c.viewingSeconds)}</TableCell>
              <TableCell align="right" sx={{ ...num, display: { xs: 'none', sm: 'table-cell' } }}>{formatCount(c.sessions)}</TableCell>
              <TableCell align="right" sx={{ ...num, display: { xs: 'none', sm: 'table-cell' } }}>{formatCount(c.tvs)}</TableCell>
              <TableCell><ShareBar value={c.sharePercent} max={max} label={formatPercent(c.sharePercent)} /></TableCell>
            </TableRow>
          ))}
          {channels.length === 0 && <EmptyRow cols={5} text="No channel was watched in this period." />}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

export function AppTable({ apps }: { apps: AnalyticsApp[] }) {
  const max = Math.max(0, ...apps.map((a) => a.launches));
  return (
    <TableContainer>
      <Table size="small" aria-label="Most opened apps">
        <TableHead>
          <TableRow>
            <TableCell>App</TableCell>
            <TableCell align="right">TVs</TableCell>
            <TableCell sx={{ width: { sm: '45%' } }} align="right">Launches</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {apps.map((a) => (
            <TableRow key={a.subject}>
              <TableCell sx={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={a.subject}>
                <Typography variant="body2" sx={{ fontWeight: 500 }} noWrap>{a.label}</Typography>
                <Typography variant="caption" color="text.secondary" noWrap component="div">{a.subject}</Typography>
              </TableCell>
              <TableCell align="right" sx={num}>{formatCount(a.tvs)}</TableCell>
              <TableCell><ShareBar value={a.launches} max={max} label={formatCount(a.launches)} /></TableCell>
            </TableRow>
          ))}
          {apps.length === 0 && <EmptyRow cols={3} text="No app was opened in this period." />}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

/** The daily charts' numbers as a table, newest day first. */
export function DailyTable({ daily }: { daily: AnalyticsDay[] }) {
  return (
    <TableContainer sx={{ maxHeight: 360 }}>
      <Table size="small" stickyHeader aria-label="Usage per day">
        <TableHead>
          <TableRow>
            <TableCell>Day</TableCell>
            <TableCell align="right">Viewing</TableCell>
            <TableCell align="right">Active TVs</TableCell>
            <TableCell align="right" sx={{ display: { xs: 'none', sm: 'table-cell' } }}>App launches</TableCell>
            <TableCell align="right">Occupancy</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {[...daily].reverse().map((d) => (
            <TableRow key={d.date}>
              <TableCell sx={{ whiteSpace: 'nowrap' }}>{longDayLabel(d.date)}</TableCell>
              <TableCell align="right" sx={num}>{formatViewing(d.viewingSeconds)}</TableCell>
              <TableCell align="right" sx={num}>{formatCount(d.activeTvs)}</TableCell>
              <TableCell align="right" sx={{ ...num, display: { xs: 'none', sm: 'table-cell' } }}>{formatCount(d.appLaunches)}</TableCell>
              <TableCell align="right" sx={num}>{formatPercent(d.occupancyPercent)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
