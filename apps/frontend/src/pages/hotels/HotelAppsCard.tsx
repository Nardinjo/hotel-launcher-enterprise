import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Alert, Card, CardContent, CardHeader, IconButton, Link, List, ListItem, ListItemAvatar, ListItemText, Stack, Typography } from '@mui/material';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import type { DeviceApp } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { QueryState } from '../../components/QueryState';
import { useAppMutations, useHotelApps } from '../../hooks/appQueries';
import { AppIcon } from '../apps/appStatus';

/** The hotel's apps in TV home-screen order; moving one saves the new order right away. */
export function HotelAppsCard({ hotelId, canEdit }: { hotelId: string; canEdit: boolean }) {
  const apps = useHotelApps(hotelId);
  const { setOrder } = useAppMutations();
  const [error, setError] = useState<string | null>(null);
  const list = apps.data ?? [];

  const move = async (index: number, by: -1 | 1) => {
    const next = [...list];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item!);
    setError(null);
    try {
      await setOrder.mutateAsync({ hotelId, appIds: next.map((a) => a.appId) });
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const describe = (a: DeviceApp) =>
    [a.release ? `Installs ${a.release.versionName || a.release.versionCode}` : 'Preinstalled', a.showOnHome ? null : 'not on the home screen'].filter(Boolean).join(' · ');

  return (
    <Card>
      <CardHeader title="Apps" subheader="In the order guests see them on the TV home screen." />
      <CardContent sx={{ pt: 0 }}>
        {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
        <QueryState isLoading={apps.isLoading} error={apps.error} onRetry={() => void apps.refetch()}>
          {list.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              No apps. <Link component={RouterLink} to="/apps">Choose apps for this hotel under Apps</Link>
            </Typography>
          ) : (
            <List dense disablePadding>
              {list.map((a, i) => (
                <ListItem
                  key={a.appId}
                  disableGutters
                  divider={i < list.length - 1}
                  secondaryAction={canEdit && (
                    <Stack direction="row">
                      <IconButton size="small" aria-label={`Move ${a.label} up`} disabled={i === 0 || setOrder.isPending} onClick={() => void move(i, -1)}><ArrowUpwardIcon fontSize="small" /></IconButton>
                      <IconButton size="small" aria-label={`Move ${a.label} down`} disabled={i === list.length - 1 || setOrder.isPending} onClick={() => void move(i, 1)}><ArrowDownwardIcon fontSize="small" /></IconButton>
                    </Stack>
                  )}
                >
                  <ListItemAvatar sx={{ minWidth: 48 }}><AppIcon url={a.iconUrl} label={a.label} size={32} /></ListItemAvatar>
                  <ListItemText
                    primary={<Link component={RouterLink} to={`/apps/${a.appId}`} color="inherit" underline="hover">{a.label}</Link>}
                    secondary={describe(a)}
                  />
                </ListItem>
              ))}
            </List>
          )}
        </QueryState>
      </CardContent>
    </Card>
  );
}
