import { Avatar, Chip } from '@mui/material';
import AndroidOutlined from '@mui/icons-material/AndroidOutlined';
import type { AppCategory, AppInstallState, InstallSummary } from '@hle/shared';

export const CATEGORY_LABELS: Record<AppCategory, string> = {
  streaming: 'Streaming', music: 'Music', news: 'News', kids: 'Kids', games: 'Games', hotel: 'Hotel services', utilities: 'Utilities', other: 'Other',
};

const STATES: Record<AppInstallState, { label: string; color: 'success' | 'info' | 'warning' | 'error' | 'default' }> = {
  installed: { label: 'Installed', color: 'success' },
  pending: { label: 'Waiting for TV', color: 'default' },
  downloading: { label: 'Downloading', color: 'info' },
  installing: { label: 'Installing', color: 'info' },
  failed: { label: 'Failed', color: 'error' },
  needs_device_owner: { label: 'Needs device owner', color: 'warning' },
  not_installed: { label: 'Not installed', color: 'default' },
};

export const installStateLabel = (s: AppInstallState) => STATES[s].label;

export function InstallStateChip({ state }: { state: AppInstallState }) {
  return <Chip size="small" variant="outlined" color={STATES[state].color} label={STATES[state].label} />;
}

/** 1536 → "1.5 KB"; binary units, as Android shows sizes. */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

/**
 * "12 of 14 TVs up to date · 1 failed", or for an app that is not uploaded (TVs only show it)
 * "On 3 of 14 TVs"; or why there is nothing to count.
 */
export function installSummaryText(s: InstallSummary, rolledOut: boolean, preinstalled = false): string {
  if (!rolledOut) return 'Not rolled out';
  if (!s.devices) return 'No TVs in these hotels';
  const tvs = `${s.devices} ${s.devices === 1 ? 'TV' : 'TVs'}`;
  if (preinstalled) return `On ${s.upToDate} of ${tvs}`;
  const parts = [`${s.upToDate} of ${tvs} up to date`];
  if (s.pending) parts.push(`${s.pending} updating`);
  if (s.failed) parts.push(`${s.failed} failed`);
  return parts.join(' · ');
}

export function AppIcon({ url, label, size = 40 }: { url: string | null; label: string; size?: number }) {
  return (
    <Avatar variant="rounded" src={url ?? undefined} alt={label} sx={{ width: size, height: size, bgcolor: url ? 'transparent' : 'action.selected', color: 'text.secondary' }}>
      <AndroidOutlined fontSize={size > 48 ? 'large' : 'small'} />
    </Avatar>
  );
}
