import { useState } from 'react';
import { Box, Button, Card, CardActions, CardContent, Grid, Stack, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import type { Playlist } from '@hle/shared';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useMediaMutations, usePlaylists } from '../../hooks/mediaQueries';
import { formatRelative } from '../../utils/format';
import { formatSeconds } from '../../utils/media';
import { MediaThumb } from './MediaThumb';
import { PlaylistEditor } from './PlaylistEditor';

export function PlaylistsTab() {
  const { can } = useAuth();
  const manage = can('media.manage');
  const playlists = usePlaylists();
  const { removePlaylist } = useMediaMutations();
  const [editing, setEditing] = useState<Playlist | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Playlist | null>(null);
  const rows = playlists.data ?? [];

  return (
    <>
      {manage && (
        <Stack direction="row" sx={{ mb: 2, justifyContent: 'flex-end' }}>
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>New playlist</Button>
        </Stack>
      )}
      <QueryState isLoading={playlists.isLoading} error={playlists.error} onRetry={() => void playlists.refetch()}>
        {rows.length === 0 ? (
          <Card><Box sx={{ py: 8, px: 2, textAlign: 'center', color: 'text.secondary' }}>No playlists yet. A playlist is an ordered set of images and videos that TVs play in a loop.</Box></Card>
        ) : (
          <Grid container spacing={2}>
            {rows.map((p) => (
              <Grid key={p.id} size={{ xs: 12, md: 6, lg: 4 }}>
                <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                  <CardContent sx={{ flex: 1 }}>
                    <Typography variant="h6" noWrap>{p.name}</Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                      {p.items.length} {p.items.length === 1 ? 'item' : 'items'} · {p.totalSeconds === null ? 'length unknown' : formatSeconds(p.totalSeconds)} · {p.scheduleCount ? `${p.scheduleCount} ${p.scheduleCount === 1 ? 'schedule' : 'schedules'}` : 'not scheduled'}
                    </Typography>
                    <Stack direction="row" spacing={0.75} sx={{ overflow: 'hidden' }}>
                      {p.items.slice(0, 4).map((i, idx) => <Box key={`${i.assetId}-${idx}`} sx={{ width: 88 }}><MediaThumb asset={i.asset} /></Box>)}
                      {p.items.length > 4 && <Typography variant="caption" color="text.secondary" sx={{ alignSelf: 'center' }}>+{p.items.length - 4}</Typography>}
                    </Stack>
                    <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1.5 }}>Updated {formatRelative(p.updatedAt)}{p.updatedBy ? ` by ${p.updatedBy}` : ''}</Typography>
                  </CardContent>
                  <CardActions>
                    <Button size="small" onClick={() => setEditing(p)}>{manage ? 'Edit' : 'Preview'}</Button>
                    {manage && <Button size="small" color="error" onClick={() => setDeleting(p)} disabled={p.scheduleCount > 0} title={p.scheduleCount ? 'Delete its schedules first' : undefined}>Delete</Button>}
                  </CardActions>
                </Card>
              </Grid>
            ))}
          </Grid>
        )}
      </QueryState>
      <PlaylistEditor open={creating || !!editing} playlist={editing} onClose={() => { setCreating(false); setEditing(null); }} />
      <ConfirmDialog
        open={!!deleting}
        title={`Delete ${deleting?.name ?? ''}?`}
        message="The playlist is removed. Its images and videos stay in the library."
        confirmLabel="Delete"
        destructive
        onConfirm={() => removePlaylist.mutateAsync(deleting!.id)}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}
