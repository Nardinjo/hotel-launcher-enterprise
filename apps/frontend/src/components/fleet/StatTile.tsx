import type { ReactNode } from 'react';
import { Box, Card, CardActionArea, CardContent, Skeleton, Typography } from '@mui/material';
import { Link as RouterLink } from 'react-router-dom';

interface Props {
  label: string;
  value: number | string | undefined;
  hint?: ReactNode;
  icon?: ReactNode;
  to?: string;
}

/** Headline number with a short qualifier; links to the detailed view when `to` is set. */
export function StatTile({ label, value, hint, icon, to }: Props) {
  const body = (
    <CardContent>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
        <Typography variant="body2" color="text.secondary">{label}</Typography>
        {icon && <Box sx={{ color: 'text.secondary', display: 'flex' }}>{icon}</Box>}
      </Box>
      <Typography variant="h4" component="p" sx={{ fontVariantNumeric: 'tabular-nums' }}>
        {value === undefined ? <Skeleton width={64} /> : value}
      </Typography>
      {hint && <Box sx={{ mt: 0.5, minHeight: 20 }}>{hint}</Box>}
    </CardContent>
  );
  return <Card sx={{ height: '100%' }}>{to ? <CardActionArea component={RouterLink} to={to} sx={{ height: '100%' }}>{body}</CardActionArea> : body}</Card>;
}
