import { Box, Tooltip, Typography } from '@mui/material';
import type { BreakdownItem } from '@hle/shared';
import { useChartColors } from '../../utils/chartTheme';

/**
 * Horizontal bars for a ranked single-series breakdown. Plain HTML keeps labels readable at any
 * width; each row is hoverable and states its count, so colour never carries the value alone.
 */
export function BreakdownBars({ items, emptyText = 'No data yet' }: { items: BreakdownItem[]; emptyText?: string }) {
  const c = useChartColors();
  const max = Math.max(1, ...items.map((i) => i.count));
  const total = items.reduce((a, i) => a + i.count, 0);
  if (!items.length) return <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>{emptyText}</Typography>;
  return (
    <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0, display: 'grid', gap: 1.25 }}>
      {items.map((item) => (
        <Tooltip key={item.label} title={`${item.label}: ${item.count} (${Math.round((item.count / total) * 100)}%)`} placement="top-start">
          <Box component="li" sx={{ display: 'grid', gridTemplateColumns: 'minmax(72px, 30%) 1fr auto', alignItems: 'center', gap: 1.5 }}>
            <Typography variant="body2" noWrap title={item.label}>{item.label}</Typography>
            <Box sx={{ height: 10, borderRadius: '0 4px 4px 0', bgcolor: c.series1, width: `${(item.count / max) * 100}%`, minWidth: 4 }} />
            <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums', minWidth: 28, textAlign: 'right' }}>{item.count}</Typography>
          </Box>
        </Tooltip>
      ))}
    </Box>
  );
}
