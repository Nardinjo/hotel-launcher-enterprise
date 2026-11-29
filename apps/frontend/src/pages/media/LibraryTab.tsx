import { useRef, useState } from 'react';
import {
  Alert, Box, Button, Card, CardActions, CardContent, Dialog, DialogActions, DialogContent, DialogTitle, Grid, IconButton,
  InputAdornment, LinearProgress, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from '@mui/material';
import UploadOutlined from '@mui/icons-material/UploadOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import SearchIcon from '@mui/icons-material/Search';
import { MEDIA_AUDIO_MIME_TYPES, MEDIA_IMAGE_MIME_TYPES, MEDIA_VIDEO_MIME_TYPES, type MediaAsset, type MediaKind } from '@hle/shared';
import { errorMessage, toApiError } from '../../api/client';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useMediaAssets, useMediaMutations } from '../../hooks/mediaQueries';
import { useDebounce } from '../../hooks/useDebounce';
import { formatBytes, formatRelative } from '../../utils/format';
import { fileProblem, formatSeconds } from '../../utils/media';
import { MediaThumb } from './MediaThumb';

const ACCEPT = [...MEDIA_IMAGE_MIME_TYPES, ...MEDIA_VIDEO_MIME_TYPES, ...MEDIA_AUDIO_MIME_TYPES, '.mp3', '.m4a', '.aac', '.ogg'].join(',');

/** An upload error in one line, without the generic prefix when the server only objects to the file. */
const uploadError = (name: string, err: unknown) => {
  const details = toApiError(err).details;
  return `${name}: ${details?.length ? details.map((d) => d.message).join(' ') : errorMessage(err)}`;
};

function RenameDialog({ asset, onClose }: { asset: MediaAsset | null; onClose: () => void }) {
  const { rename } = useMediaMutations();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [lastId, setLastId] = useState<string | null>(null);
  if (asset && asset.id !== lastId) {
    setLastId(asset.id);
    setName(asset.name);
    setError(null);
  }
  const save = async () => {
    if (!asset) return;
    try {
      await rename.mutateAsync({ id: asset.id, name: name.trim() });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <Dialog open={!!asset} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Rename</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <TextField autoFocus fullWidth label="Name" value={name} onChange={(e) => setName(e.target.value)} sx={{ mt: 1 }} slotProps={{ htmlInput: { maxLength: 200 } }} />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={() => void save()} disabled={!name.trim()} loading={rename.isPending}>Save</Button>
      </DialogActions>
    </Dialog>
  );
}

export function LibraryTab() {
  const { can } = useAuth();
  const manage = can('media.manage');
  const [kind, setKind] = useState<MediaKind | ''>('');
  const [search, setSearch] = useState('');
  const debounced = useDebounce(search);
  const assets = useMediaAssets({ kind: kind || undefined, search: debounced || undefined });
  const { upload, removeAsset } = useMediaMutations();
  const input = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<{ name: string; progress: number; index: number; total: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [renaming, setRenaming] = useState<MediaAsset | null>(null);
  const [deleting, setDeleting] = useState<MediaAsset | null>(null);

  const uploadFiles = async (files: File[]) => {
    if (input.current) input.current.value = '';
    const problems: string[] = [];
    const ok = files.filter((f) => {
      const p = fileProblem(f);
      if (p) problems.push(p);
      return !p;
    });
    for (const [i, f] of ok.entries()) {
      setQueue({ name: f.name, progress: 0, index: i + 1, total: ok.length });
      try {
        await upload.mutateAsync({ file: f, onProgress: (progress) => setQueue({ name: f.name, progress, index: i + 1, total: ok.length }) });
      } catch (err) {
        problems.push(uploadError(f.name, err));
      }
    }
    setQueue(null);
    setErrors(problems);
  };

  const rows = assets.data ?? [];
  return (
    <>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ mb: 2, alignItems: { md: 'center' } }}>
        <TextField
          placeholder="Search by name"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          sx={{ flex: 1 }}
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }, htmlInput: { 'aria-label': 'Search media' } }}
        />
        <ToggleButtonGroup size="small" exclusive value={kind} onChange={(_e, v: MediaKind | '' | null) => setKind(v ?? '')} aria-label="Kind">
          <ToggleButton value="">All</ToggleButton>
          <ToggleButton value="image">Images</ToggleButton>
          <ToggleButton value="video">Videos</ToggleButton>
          <ToggleButton value="audio">Music</ToggleButton>
        </ToggleButtonGroup>
        {manage && (
          <>
            <input ref={input} type="file" accept={ACCEPT} multiple hidden onChange={(e) => void uploadFiles([...(e.target.files ?? [])])} aria-label="Media files" />
            <Button variant="contained" startIcon={<UploadOutlined />} onClick={() => input.current?.click()} disabled={!!queue}>Upload</Button>
          </>
        )}
      </Stack>
      {queue && (
        <Card sx={{ mb: 2 }}>
          <CardContent>
            <Typography variant="body2" sx={{ mb: 1 }}>
              {queue.total > 1 ? `${queue.index} of ${queue.total}: ` : ''}{queue.name} · {queue.progress < 1 ? `uploading ${Math.round(queue.progress * 100)}%` : 'preparing for TVs…'}
            </Typography>
            <LinearProgress variant={queue.progress < 1 ? 'determinate' : 'indeterminate'} value={queue.progress * 100} aria-label="Upload progress" />
          </CardContent>
        </Card>
      )}
      {errors.length > 0 && (
        <Alert severity="error" onClose={() => setErrors([])} sx={{ mb: 2 }}>
          {errors.map((e) => <Box key={e}>{e}</Box>)}
        </Alert>
      )}
      <QueryState isLoading={assets.isLoading} error={assets.error} onRetry={() => void assets.refetch()}>
        {rows.length === 0 ? (
          <Card>
            <Box sx={{ py: 8, px: 2, textAlign: 'center', color: 'text.secondary' }}>
              {search || kind ? 'Nothing matches.' : 'No media yet. Upload images (PNG, JPEG, WebP) and videos (MP4, WebM) to build playlists for hotel TVs, and music (MP3, M4A, AAC, Ogg) for welcome screens.'}
            </Box>
          </Card>
        ) : (
          <Grid container spacing={2}>
            {rows.map((a) => (
              <Grid key={a.id} size={{ xs: 12, sm: 6, md: 4, lg: 3 }}>
                <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                  <MediaThumb asset={a} />
                  <CardContent sx={{ flex: 1, pb: 1 }}>
                    <Typography variant="subtitle2" noWrap title={a.name}>{a.name}</Typography>
                    <Typography variant="caption" color="text.secondary" component="div">
                      {[a.kind === 'video' ? `Video · ${formatSeconds(a.durationSeconds)}` : a.kind === 'audio' ? (a.durationSeconds ? `Music · ${formatSeconds(a.durationSeconds)}` : 'Music') : 'Image', a.width && a.height ? `${a.width}×${a.height}` : null, formatBytes(a.sizeBytes)].filter(Boolean).join(' · ')}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" component="div">
                      {a.kind === 'audio' ? 'For welcome screens' : a.playlistCount ? `In ${a.playlistCount} ${a.playlistCount === 1 ? 'playlist' : 'playlists'}` : 'Not in a playlist'} · added {formatRelative(a.createdAt)}
                    </Typography>
                  </CardContent>
                  {manage && (
                    <CardActions sx={{ pt: 0 }}>
                      <Tooltip title="Rename"><IconButton size="small" aria-label={`Rename ${a.name}`} onClick={() => setRenaming(a)}><EditOutlined fontSize="small" /></IconButton></Tooltip>
                      <Tooltip title={a.playlistCount ? 'Remove it from its playlists first' : 'Delete'}>
                        <span><IconButton size="small" aria-label={`Delete ${a.name}`} onClick={() => setDeleting(a)} disabled={a.playlistCount > 0}><DeleteOutline fontSize="small" /></IconButton></span>
                      </Tooltip>
                    </CardActions>
                  )}
                </Card>
              </Grid>
            ))}
          </Grid>
        )}
      </QueryState>
      <RenameDialog asset={renaming} onClose={() => setRenaming(null)} />
      <ConfirmDialog
        open={!!deleting}
        title={`Delete ${deleting?.name ?? ''}?`}
        message="It is removed from the library. TVs are not affected, because no playlist or welcome screen uses it."
        confirmLabel="Delete"
        destructive
        onConfirm={() => removeAsset.mutateAsync(deleting!.id)}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}
