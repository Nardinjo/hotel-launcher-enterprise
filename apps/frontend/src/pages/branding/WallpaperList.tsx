import { useRef, useState } from 'react';
import { Alert, Box, Button, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import ArrowBackIosNewIcon from '@mui/icons-material/ArrowBackIosNew';
import ArrowForwardIosIcon from '@mui/icons-material/ArrowForwardIos';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import { THEME_WALLPAPER_MAX, WALLPAPER_MAX_BYTES } from '@hle/shared';
import { IMAGE_TYPES, responsiveImage } from '../../utils/images';

interface Props {
  files: string[];
  mediaPath: string;
  disabled: boolean;
  uploading: boolean;
  onUpload: (file: File) => Promise<void>;
  onChange: (files: string[]) => void;
}

/** Wallpapers in display order: upload, move earlier or later, remove. */
export function WallpaperList({ files, mediaPath, disabled, uploading, onUpload, onChange }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const move = (i: number, by: number) => {
    const next = [...files];
    const [f] = next.splice(i, 1);
    next.splice(i + by, 0, f!);
    onChange(next);
  };
  const pick = async (list: FileList | null) => {
    // Copy first: clearing the input empties its live FileList.
    const files = Array.from(list ?? []);
    if (input.current) input.current.value = '';
    setError(null);
    for (const file of files) {
      if (!IMAGE_TYPES.includes(file.type)) { setError(`${file.name}: use a PNG, JPEG or WebP image.`); return; }
      if (file.size > WALLPAPER_MAX_BYTES) { setError(`${file.name} is larger than ${WALLPAPER_MAX_BYTES / 1024 / 1024} MB.`); return; }
      try {
        await onUpload(file);
      } catch (err) {
        setError(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
        return;
      }
    }
  };
  const full = files.length >= THEME_WALLPAPER_MAX;
  return (
    <Box>
      {error && <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => setError(null)}>{error}</Alert>}
      {files.length > 0 && (
        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', mb: 1.5 }}>
          {files.map((f, i) => (
            <Box key={f} sx={{ border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden' }}>
              <Box component="img" {...responsiveImage(`${mediaPath}${f}`, 320)} loading="lazy" decoding="async" alt={`Wallpaper ${i + 1}`} sx={{ display: 'block', width: '100%', aspectRatio: '16 / 9', objectFit: 'contain', bgcolor: '#0b0b0f' }} />
              <Stack direction="row" sx={{ alignItems: 'center', px: 0.5 }}>
                <Typography variant="caption" color="text.secondary" sx={{ flex: 1, pl: 0.5 }}>{i + 1}</Typography>
                <Tooltip title="Show earlier"><span><IconButton size="small" disabled={disabled || i === 0} onClick={() => move(i, -1)} aria-label={`Move wallpaper ${i + 1} earlier`}><ArrowBackIosNewIcon sx={{ fontSize: 14 }} /></IconButton></span></Tooltip>
                <Tooltip title="Show later"><span><IconButton size="small" disabled={disabled || i === files.length - 1} onClick={() => move(i, 1)} aria-label={`Move wallpaper ${i + 1} later`}><ArrowForwardIosIcon sx={{ fontSize: 14 }} /></IconButton></span></Tooltip>
                <Tooltip title="Remove"><span><IconButton size="small" disabled={disabled} onClick={() => onChange(files.filter((x) => x !== f))} aria-label={`Remove wallpaper ${i + 1}`}><DeleteOutlined fontSize="small" /></IconButton></span></Tooltip>
              </Stack>
            </Box>
          ))}
        </Box>
      )}
      <input ref={input} type="file" accept={IMAGE_TYPES.join(',')} multiple hidden onChange={(e) => void pick(e.target.files)} aria-label="Wallpaper files" />
      {!disabled && (
        <Button variant="outlined" startIcon={<UploadFileOutlined />} onClick={() => input.current?.click()} loading={uploading} disabled={full}>
          Upload wallpapers
        </Button>
      )}
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
        {full ? `A theme holds up to ${THEME_WALLPAPER_MAX} wallpapers. Remove one to add another.` : `PNG, JPEG or WebP up to ${WALLPAPER_MAX_BYTES / 1024 / 1024} MB, shown whole on the TV, never cropped. Up to ${THEME_WALLPAPER_MAX}.`}
      </Typography>
    </Box>
  );
}
