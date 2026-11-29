import { useEffect, useMemo, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, Grid, IconButton, InputAdornment, List, ListItem,
  Stack, TextField, Tooltip, Typography,
} from '@mui/material';
import ArrowUpward from '@mui/icons-material/ArrowUpward';
import ArrowDownward from '@mui/icons-material/ArrowDownward';
import Close from '@mui/icons-material/Close';
import AddIcon from '@mui/icons-material/Add';
import { PLAYLIST_MAX_ITEMS, SLIDE_SECONDS, type MediaAsset, type Playlist, type PlaylistItemDetail } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { QueryState } from '../../components/QueryState';
import { useMediaAssets, useMediaMutations } from '../../hooks/mediaQueries';
import { formatSeconds, move, totalSeconds } from '../../utils/media';
import { MediaThumb } from './MediaThumb';
import { PlaylistPreview } from './PlaylistPreview';

function Picker({ open, onClose, onAdd }: { open: boolean; onClose: () => void; onAdd: (assets: MediaAsset[]) => void }) {
  const assets = useMediaAssets({}, open);
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => {
    if (open) setPicked([]);
  }, [open]);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  // Music is for welcome screens; playlists play images and videos.
  const rows = (assets.data ?? []).filter((a) => a.kind !== 'audio');
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>Add media</DialogTitle>
      <DialogContent>
        <QueryState isLoading={assets.isLoading} error={assets.error} onRetry={() => void assets.refetch()}>
          {rows.length === 0 && <Typography color="text.secondary">The library is empty. Upload media in the Library tab first.</Typography>}
          <Grid container spacing={1.5}>
            {rows.map((a) => (
              <Grid key={a.id} size={{ xs: 6, sm: 4, md: 3 }}>
                <Box
                  role="checkbox"
                  aria-checked={picked.includes(a.id)}
                  aria-label={a.name}
                  tabIndex={0}
                  onClick={() => toggle(a.id)}
                  onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(a.id); } }}
                  sx={{ cursor: 'pointer', borderRadius: 1, outline: picked.includes(a.id) ? (t) => `3px solid ${t.palette.primary.main}` : 'none', position: 'relative' }}
                >
                  <MediaThumb asset={a} />
                  <Checkbox checked={picked.includes(a.id)} tabIndex={-1} size="small" sx={{ position: 'absolute', top: 2, left: 2, bgcolor: 'background.paper', p: 0.25, '&:hover': { bgcolor: 'background.paper' } }} slotProps={{ input: { 'aria-hidden': true } }} />
                  <Typography variant="caption" noWrap component="div" sx={{ mt: 0.5 }}>{a.name}</Typography>
                </Box>
              </Grid>
            ))}
          </Grid>
        </QueryState>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={!picked.length} onClick={() => { onAdd(picked.map((id) => rows.find((a) => a.id === id)!)); onClose(); }}>
          Add {picked.length || ''}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

interface Props {
  open: boolean;
  playlist: Playlist | null;
  onClose: () => void;
}

export function PlaylistEditor({ open, playlist, onClose }: Props) {
  const { createPlaylist, updatePlaylist } = useMediaMutations();
  const [name, setName] = useState('');
  const [items, setItems] = useState<PlaylistItemDetail[]>([]);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(playlist?.name ?? '');
    setItems(playlist?.items ?? []);
    setError(null);
  }, [open, playlist]);

  const badSeconds = items.some((i) => i.asset.kind === 'image' && (!Number.isInteger(i.durationSeconds) || i.durationSeconds < SLIDE_SECONDS.min || i.durationSeconds > SLIDE_SECONDS.max));
  const total = useMemo(() => totalSeconds(items), [items]);
  const pending = createPlaylist.isPending || updatePlaylist.isPending;

  const save = async () => {
    setError(null);
    const body = { name: name.trim(), items: items.map((i) => ({ assetId: i.assetId, durationSeconds: i.durationSeconds })) };
    try {
      if (playlist) await updatePlaylist.mutateAsync({ id: playlist.id, body });
      else await createPlaylist.mutateAsync(body);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const add = (assets: MediaAsset[]) =>
    setItems((list) => [...list, ...assets.map((a) => ({ assetId: a.id, durationSeconds: SLIDE_SECONDS.default, asset: a }))].slice(0, PLAYLIST_MAX_ITEMS));

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="lg">
      <DialogTitle>{playlist ? `Edit ${playlist.name}` : 'New playlist'}</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {playlist && playlist.scheduleCount > 0 && (
          <Alert severity="info" sx={{ mb: 2 }}>
            {playlist.scheduleCount} {playlist.scheduleCount === 1 ? 'schedule plays' : 'schedules play'} this playlist. TVs pick up changes within a minute.
          </Alert>
        )}
        <Grid container spacing={3}>
          <Grid size={{ xs: 12, md: 7 }}>
            <TextField fullWidth label="Name" value={name} onChange={(e) => setName(e.target.value)} sx={{ mt: 1, mb: 2 }} slotProps={{ htmlInput: { maxLength: 120 } }} />
            <Stack direction="row" sx={{ alignItems: 'center', mb: 1 }}>
              <Typography variant="subtitle2" sx={{ flex: 1 }}>
                {items.length} {items.length === 1 ? 'item' : 'items'} · {total === null ? 'length unknown' : `${formatSeconds(total)} per loop`}
              </Typography>
              <Button startIcon={<AddIcon />} onClick={() => setPicking(true)} disabled={items.length >= PLAYLIST_MAX_ITEMS}>Add media</Button>
            </Stack>
            {items.length === 0 ? (
              <Box sx={{ border: 1, borderColor: 'divider', borderStyle: 'dashed', borderRadius: 1, p: 4, textAlign: 'center', color: 'text.secondary' }}>
                Add images and videos from the library. They play in this order, then start again.
              </Box>
            ) : (
              <List dense disablePadding sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
                {items.map((i, idx) => (
                  <ListItem key={`${i.assetId}-${idx}`} divider={idx < items.length - 1} sx={{ gap: 1.5, py: 1 }}>
                    <Typography variant="caption" color="text.secondary" sx={{ width: 20, textAlign: 'right' }}>{idx + 1}</Typography>
                    <Box sx={{ width: 96 }}><MediaThumb asset={i.asset} /></Box>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body2" noWrap>{i.asset.name}</Typography>
                      {i.asset.kind === 'video' && <Typography variant="caption" color="text.secondary">Video · plays to the end ({formatSeconds(i.asset.durationSeconds)})</Typography>}
                    </Box>
                    {i.asset.kind === 'image' && (
                      <TextField
                        size="small"
                        type="number"
                        label="Show for"
                        value={i.durationSeconds}
                        onChange={(e) => setItems((list) => list.map((x, j) => (j === idx ? { ...x, durationSeconds: Number(e.target.value) } : x)))}
                        error={!Number.isInteger(i.durationSeconds) || i.durationSeconds < SLIDE_SECONDS.min || i.durationSeconds > SLIDE_SECONDS.max}
                        sx={{ width: 110 }}
                        slotProps={{ input: { endAdornment: <InputAdornment position="end">s</InputAdornment> }, htmlInput: { min: SLIDE_SECONDS.min, max: SLIDE_SECONDS.max, 'aria-label': `Seconds for ${i.asset.name}` } }}
                      />
                    )}
                    <Stack direction="row">
                      <Tooltip title="Move up"><span><IconButton size="small" aria-label={`Move ${i.asset.name} up`} disabled={idx === 0} onClick={() => setItems((l) => move(l, idx, idx - 1))}><ArrowUpward fontSize="small" /></IconButton></span></Tooltip>
                      <Tooltip title="Move down"><span><IconButton size="small" aria-label={`Move ${i.asset.name} down`} disabled={idx === items.length - 1} onClick={() => setItems((l) => move(l, idx, idx + 1))}><ArrowDownward fontSize="small" /></IconButton></span></Tooltip>
                      <Tooltip title="Remove"><IconButton size="small" aria-label={`Remove ${i.asset.name}`} onClick={() => setItems((l) => l.filter((_x, j) => j !== idx))}><Close fontSize="small" /></IconButton></Tooltip>
                    </Stack>
                  </ListItem>
                ))}
              </List>
            )}
            {badSeconds && <Typography variant="caption" color="error">Images show for {SLIDE_SECONDS.min} to {SLIDE_SECONDS.max} seconds.</Typography>}
          </Grid>
          <Grid size={{ xs: 12, md: 5 }}>
            <Typography variant="subtitle2" sx={{ mt: 1, mb: 1 }}>Preview</Typography>
            <PlaylistPreview items={items} />
          </Grid>
        </Grid>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={() => void save()} disabled={!name.trim() || badSeconds} loading={pending}>{playlist ? 'Save playlist' : 'Create playlist'}</Button>
      </DialogActions>
      <Picker open={picking} onClose={() => setPicking(false)} onAdd={add} />
    </Dialog>
  );
}
