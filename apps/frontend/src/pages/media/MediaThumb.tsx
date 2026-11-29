import { Box } from '@mui/material';
import MusicNoteOutlined from '@mui/icons-material/MusicNoteOutlined';
import PlayCircleOutline from '@mui/icons-material/PlayCircleOutlined';
import type { MediaAsset } from '@hle/shared';

/** A 16:9 preview of a library item: the image thumbnail, the video's first frame, or a note for music. */
export function MediaThumb({ asset, height }: { asset: MediaAsset; height?: number }) {
  return (
    <Box sx={{ position: 'relative', aspectRatio: '16 / 9', height, bgcolor: 'common.black', borderRadius: 1, overflow: 'hidden', flexShrink: 0 }}>
      {asset.kind === 'audio' ? (
        <Box sx={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center', color: 'grey.400' }}>
          <MusicNoteOutlined fontSize="large" aria-label="Music" />
        </Box>
      ) : asset.kind === 'image' ? (
        <Box component="img" src={asset.thumbnailUrl ?? asset.url} alt="" loading="lazy" sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      ) : (
        <>
          {/* #t=0.1 asks the browser for a frame rather than a blank first one. */}
          <Box component="video" src={`${asset.url}#t=0.1`} preload="metadata" muted playsInline sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
          <PlayCircleOutline sx={{ position: 'absolute', right: 6, bottom: 6, color: 'common.white', filter: 'drop-shadow(0 1px 2px rgba(0,0,0,.6))' }} fontSize="small" aria-label="Video" />
        </>
      )}
    </Box>
  );
}
