import { useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  LinearProgress,
  Stack,
  Typography,
} from '@mui/material';
import MusicNoteOutlined from '@mui/icons-material/MusicNoteOutlined';
import UploadOutlined from '@mui/icons-material/UploadOutlined';
import {
  MEDIA_AUDIO_MIME_TYPES,
  MEDIA_IMAGE_MIME_TYPES,
  MEDIA_VIDEO_MIME_TYPES,
  type MediaAsset,
  type MediaKind,
  type WelcomeAssetRef,
} from '@hle/shared';
import { errorMessage } from '../../../api/client';
import { QueryState } from '../../../components/QueryState';
import { useAuth } from '../../../context/AuthContext';
import { useMediaAssets, useMediaMutations } from '../../../hooks/mediaQueries';
import { fileProblem } from '../../../utils/media';
import { MediaThumb } from '../../media/MediaThumb';

const ACCEPT: Record<MediaKind, string> = {
  image: MEDIA_IMAGE_MIME_TYPES.join(','),
  video: MEDIA_VIDEO_MIME_TYPES.join(','),
  audio: [...MEDIA_AUDIO_MIME_TYPES, '.mp3', '.m4a', '.aac', '.ogg'].join(','),
};
const NOUN: Record<MediaKind, string> = { image: 'image', video: 'video', audio: 'music file' };

export const toRef = (a: MediaAsset): WelcomeAssetRef => ({ id: a.id, name: a.name, kind: a.kind, url: a.url, thumbnailUrl: a.thumbnailUrl });

/** The media library's files of one kind, to pick from or add to. */
function PickerDialog({ open, kind, onClose, onPick }: { open: boolean; kind: MediaKind; onClose: () => void; onPick: (a: MediaAsset) => void }) {
  const { can } = useAuth();
  const assets = useMediaAssets({ kind }, open);
  const { upload } = useMediaMutations();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onFile = async (file: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    setError(null);
    const problem = fileProblem(file);
    if (problem) return setError(problem);
    setProgress(0);
    try {
      onPick(await upload.mutateAsync({ file, onProgress: setProgress }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setProgress(null);
    }
  };

  const rows = assets.data ?? [];
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>Choose {NOUN[kind] === 'image' ? 'an image' : `a ${NOUN[kind]}`}</DialogTitle>
      <DialogContent>
        {progress !== null && <LinearProgress variant={progress < 1 ? 'determinate' : 'indeterminate'} value={progress * 100} sx={{ mb: 2 }} aria-label="Upload progress" />}
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <QueryState isLoading={assets.isLoading} error={assets.error} onRetry={() => void assets.refetch()}>
          {rows.length === 0 && <Typography color="text.secondary">No {NOUN[kind]}s in the media library yet.{can('media.manage') ? ' Upload one.' : ''}</Typography>}
          <Grid container spacing={1.5}>
            {rows.map((a) => (
              <Grid key={a.id} size={{ xs: 6, sm: 4, md: 3 }}>
                <Box component="button" type="button" onClick={() => onPick(a)} aria-label={`Choose ${a.name}`} sx={{ all: 'unset', cursor: 'pointer', display: 'block', width: '100%', borderRadius: 1, '&:focus-visible': { outline: 2, outlineColor: 'primary.main' } }}>
                  <MediaThumb asset={a} />
                  <Typography variant="caption" noWrap component="div" title={a.name} sx={{ mt: 0.5 }}>{a.name}</Typography>
                </Box>
              </Grid>
            ))}
          </Grid>
        </QueryState>
      </DialogContent>
      <DialogActions>
        {can('media.manage') && (
          <>
            <input ref={input} type="file" accept={ACCEPT[kind]} hidden onChange={(e) => void onFile(e.target.files?.[0])} aria-label={`Upload ${NOUN[kind]}`} />
            <Button startIcon={<UploadOutlined />} onClick={() => input.current?.click()} loading={progress !== null} sx={{ mr: 'auto' }}>Upload new</Button>
          </>
        )}
        <Button onClick={onClose}>Cancel</Button>
      </DialogActions>
    </Dialog>
  );
}

interface Props {
  label: string;
  kind: MediaKind;
  value: string | null;
  assets: Record<string, WelcomeAssetRef>;
  disabled?: boolean;
  helperText?: string;
  onChange: (id: string | null, asset?: MediaAsset) => void;
}

/** A library file chosen for the welcome screen, with its preview. */
export function MediaField({ label, kind, value, assets, disabled, helperText, onChange }: Props) {
  const { can } = useAuth();
  const [open, setOpen] = useState(false);
  const chosen = value ? assets[value] : undefined;
  const canPick = can('media.read');
  return (
    <Box>
      <Typography variant="subtitle2">{label}</Typography>
      {helperText && <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{helperText}</Typography>}
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mt: 0.5 }}>
        {chosen && (
          <Box sx={{ width: 128, flexShrink: 0 }}>
            {chosen.kind === 'image' && <Box component="img" src={chosen.thumbnailUrl ?? chosen.url} alt="" sx={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', borderRadius: 1, display: 'block' }} />}
            {chosen.kind === 'video' && <Box component="video" src={chosen.url} controls preload="metadata" muted sx={{ width: '100%', aspectRatio: '16 / 9', borderRadius: 1, display: 'block', bgcolor: 'common.black' }} />}
            {chosen.kind === 'audio' && <Box sx={{ display: 'grid', placeItems: 'center', aspectRatio: '16 / 9', bgcolor: 'action.hover', borderRadius: 1 }}><MusicNoteOutlined /></Box>}
          </Box>
        )}
        <Box sx={{ minWidth: 0, flex: 1 }}>
          {chosen && <Typography variant="body2" noWrap title={chosen.name}>{chosen.name}</Typography>}
          {value && !chosen && <Typography variant="body2" color="text.secondary">A file from the media library</Typography>}
          {chosen?.kind === 'audio' && <Box component="audio" src={chosen.url} controls preload="none" sx={{ width: '100%', maxWidth: 320, height: 32, mt: 0.5 }} />}
          <Stack direction="row" spacing={1} sx={{ mt: 0.5 }}>
            <Button size="small" variant="outlined" disabled={disabled || !canPick} onClick={() => setOpen(true)} aria-label={`${value ? 'Change' : 'Choose'} ${label.toLowerCase()}`}>
              {value ? 'Change' : 'Choose'}
            </Button>
            {value && <Button size="small" color="inherit" disabled={disabled} onClick={() => onChange(null)} aria-label={`Remove ${label.toLowerCase()}`}>Remove</Button>}
          </Stack>
          {!canPick && <Typography variant="caption" color="text.secondary">You need access to the media library to choose files.</Typography>}
        </Box>
      </Stack>
      <PickerDialog
        open={open}
        kind={kind}
        onClose={() => setOpen(false)}
        onPick={(a) => {
          onChange(a.id, a);
          setOpen(false);
        }}
      />
    </Box>
  );
}
