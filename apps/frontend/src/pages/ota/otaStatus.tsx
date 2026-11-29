import { Box, Chip, Stack, Typography } from '@mui/material';
import { OTA_ROLLOUT_STAGES, type OtaCampaignStatus, type OtaDeviceState, type OtaProgress } from '@hle/shared';

type Tone = 'success' | 'info' | 'warning' | 'error' | 'default';

const CAMPAIGN: Record<OtaCampaignStatus, { label: string; color: Tone }> = {
  draft: { label: 'Draft', color: 'default' },
  running: { label: 'Running', color: 'info' },
  paused: { label: 'Paused', color: 'warning' },
  completed: { label: 'Completed', color: 'success' },
  cancelled: { label: 'Cancelled', color: 'default' },
};

const DEVICE: Record<OtaDeviceState, { label: string; color: Tone }> = {
  waiting: { label: 'Waiting', color: 'default' },
  downloading: { label: 'Downloading', color: 'info' },
  installing: { label: 'Installing', color: 'info' },
  updated: { label: 'Updated', color: 'success' },
  failed: { label: 'Failed', color: 'error' },
  needs_device_owner: { label: 'Needs device owner', color: 'warning' },
};

export const deviceStateLabel = (s: OtaDeviceState) => DEVICE[s].label;

export function CampaignStatusChip({ status }: { status: OtaCampaignStatus }) {
  return <Chip size="small" variant="outlined" color={CAMPAIGN[status].color} label={CAMPAIGN[status].label} />;
}

export function OtaDeviceChip({ state }: { state: OtaDeviceState }) {
  return <Chip size="small" variant="outlined" color={DEVICE[state].color} label={DEVICE[state].label} />;
}

/** "02:00–05:00 hotel time", or "Any time" when start and end are equal. */
export function windowText(start: string, end: string): string {
  return start === end ? 'Any time' : `${start}–${end} hotel time`;
}

/** The next rollout stage above the current percentage, if any. */
export function nextStage(percent: number): number | null {
  return OTA_ROLLOUT_STAGES.find((s) => s > percent) ?? null;
}

/** Segments of the progress bar, in a fixed order, leaving out empty ones. */
export function progressSegments(p: OtaProgress): { key: string; label: string; count: number; color: string }[] {
  return [
    { key: 'updated', label: 'Updated', count: p.updated, color: 'success.main' },
    { key: 'inProgress', label: 'Updating', count: p.inProgress, color: 'info.main' },
    { key: 'failed', label: 'Failed', count: p.failed, color: 'error.main' },
    { key: 'waiting', label: 'Waiting', count: p.waiting, color: 'action.disabled' },
  ].filter((s) => s.count > 0);
}

/** Stacked bar of the TVs the campaign reaches, with a labelled legend. */
export function OtaProgressBar({ progress, compact = false }: { progress: OtaProgress; compact?: boolean }) {
  const segments = progressSegments(progress);
  return (
    <Box sx={{ minWidth: compact ? 160 : undefined }}>
      <Box
        role="img"
        aria-label={segments.map((s) => `${s.count} ${s.label.toLowerCase()}`).join(', ') || 'No TVs'}
        sx={{ display: 'flex', gap: '2px', height: compact ? 8 : 12, borderRadius: 1, overflow: 'hidden', bgcolor: 'action.hover' }}
      >
        {segments.map((s) => <Box key={s.key} sx={{ flexGrow: s.count, bgcolor: s.color }} />)}
      </Box>
      {compact ? (
        <Typography variant="caption" color="text.secondary">
          {progress.updated} of {progress.targeted} updated{progress.failed ? ` · ${progress.failed} failed` : ''}
        </Typography>
      ) : (
        <Stack direction="row" spacing={2} sx={{ mt: 1, flexWrap: 'wrap' }}>
          {segments.map((s) => (
            <Stack key={s.key} direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
              <Box sx={{ width: 10, height: 10, borderRadius: '2px', bgcolor: s.color }} />
              <Typography variant="body2">{s.label} {s.count}</Typography>
            </Stack>
          ))}
          {progress.notYetReached > 0 && <Typography variant="body2" color="text.secondary">Not reached yet {progress.notYetReached}</Typography>}
        </Stack>
      )}
    </Box>
  );
}
