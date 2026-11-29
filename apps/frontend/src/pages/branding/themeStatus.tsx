import { Chip } from '@mui/material';
import type { Theme } from '@hle/shared';

/** Live version, unpublished edits, or never published. */
export function ThemeStatusChip({ theme }: { theme: Theme }) {
  if (theme.publishedVersion === null) return <Chip size="small" variant="outlined" label="Not published" />;
  return (
    <>
      <Chip size="small" variant="outlined" color="success" label={`Live · version ${theme.publishedVersion}`} />
      {theme.hasUnpublishedChanges && <Chip size="small" variant="outlined" color="warning" label="Unpublished changes" sx={{ ml: 0.75 }} />}
    </>
  );
}
