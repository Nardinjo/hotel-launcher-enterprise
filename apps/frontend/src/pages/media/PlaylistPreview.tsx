import { useEffect, useState } from 'react';
import { Box, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import SkipNext from '@mui/icons-material/SkipNext';
import SkipPrevious from '@mui/icons-material/SkipPrevious';
import type { PlaylistItemDetail } from '@hle/shared';
import { responsiveImage } from '../../utils/images';

/**
 * Plays a playlist the way a TV does: images for their seconds, videos to the end, then around
 * again. Muted, because it runs in an admin page.
 */
export function PlaylistPreview({ items }: { items: PlaylistItemDetail[] }) {
  const [index, setIndex] = useState(0);
  const count = items.length;
  const current = count ? items[index % count] : undefined;
  const next = () => setIndex((i) => (count ? (i + 1) % count : 0));
  const previous = () => setIndex((i) => (count ? (i - 1 + count) % count : 0));

  useEffect(() => {
    if (!current || current.asset.kind !== 'image') return;
    const t = setTimeout(() => setIndex((i) => (i + 1) % count), current.durationSeconds * 1000);
    return () => clearTimeout(t);
  }, [current, count, index]);

  return (
    <Box>
      <Box sx={{ position: 'relative', aspectRatio: '16 / 9', bgcolor: 'common.black', borderRadius: 1, overflow: 'hidden' }}>
        {!current && (
          <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: 'grey.400', p: 2, textAlign: 'center' }}>
            <Typography variant="body2">Add media to see the preview.</Typography>
          </Box>
        )}
        {current?.asset.kind === 'image' && (
          <Box component="img" key={`${index}-${current.assetId}`} {...responsiveImage(current.asset.url, 640)} decoding="async" alt={current.asset.name} sx={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
        )}
        {current?.asset.kind === 'video' && (
          <Box
            component="video"
            key={`${index}-${current.assetId}`}
            src={current.asset.url}
            autoPlay
            muted
            playsInline
            onEnded={next}
            onError={next}
            aria-label={current.asset.name}
            sx={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
          />
        )}
      </Box>
      <Stack direction="row" sx={{ alignItems: 'center', mt: 0.5 }}>
        <Tooltip title="Previous"><span><IconButton size="small" onClick={previous} disabled={count < 2} aria-label="Previous item"><SkipPrevious fontSize="small" /></IconButton></span></Tooltip>
        <Tooltip title="Next"><span><IconButton size="small" onClick={next} disabled={count < 2} aria-label="Next item"><SkipNext fontSize="small" /></IconButton></span></Tooltip>
        <Typography variant="caption" color="text.secondary" noWrap sx={{ ml: 1 }}>
          {current ? `${(index % count) + 1} of ${count} · ${current.asset.name}` : ''}
        </Typography>
      </Stack>
    </Box>
  );
}
