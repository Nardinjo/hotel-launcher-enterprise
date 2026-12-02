import { useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Alert, Box, Button, Link, MenuItem, Stack, TextField, Typography } from '@mui/material';
import SystemUpdateAltOutlined from '@mui/icons-material/SystemUpdateAltOutlined';
import type { Device, OtaCampaign, OtaDeviceState } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { useBuilds, useCampaignDevices, useCampaigns, useOtaMutations } from '../../hooks/otaQueries';
import { formatRelative } from '../../utils/format';
import { OtaDeviceChip } from '../ota/otaStatus';

const buildLabel = (b: { versionName: string; versionCode: number }) => `${b.versionName || b.versionCode} (code ${b.versionCode})`;

/** What the TV is doing with the build picked for it, in plain words. */
function stateText(state: OtaDeviceState, online: boolean): string {
  switch (state) {
    case 'waiting':
      return online
        ? 'Sent to the TV. It should start downloading within a minute. If it stays here, the TV has not answered yet: check that it is switched on.'
        : 'The TV is offline. It installs this version as soon as it connects again.';
    case 'downloading':
      return 'The TV is downloading the update.';
    case 'installing':
      return 'The TV is installing the update. It restarts Hotel Launcher by itself. If the TV shows an Install screen, press Install with the remote.';
    case 'updated':
      return 'Installed.';
    case 'failed':
      return 'The TV could not install it. It tries again by itself in a few minutes.';
    case 'needs_device_owner':
      return 'This TV cannot install updates by itself yet. Press "Allow self-updates" in the Commands tab, then OK on the TV.';
  }
}

function PickStatus({ device, campaign }: { device: Device; campaign: OtaCampaign }) {
  const { act } = useOtaMutations();
  const progress = useCampaignDevices(campaign.id);
  const mine = progress.data?.find((p) => p.deviceId === device.id);
  const state: OtaDeviceState = campaign.status === 'completed' ? 'updated' : (mine?.state ?? 'waiting');
  const severity = state === 'updated' ? 'success' : state === 'failed' ? 'error' : state === 'needs_device_owner' ? 'warning' : 'info';
  return (
    <Alert
      severity={severity}
      icon={false}
      action={campaign.status === 'running' && state !== 'updated' ? (
        <Button color="inherit" size="small" loading={act.isPending} onClick={() => act.mutate({ id: campaign.id, action: 'cancel' })}>Cancel</Button>
      ) : undefined}
    >
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.5 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>Launcher {campaign.buildVersionName || campaign.buildVersionCode}</Typography>
        <OtaDeviceChip state={state} />
      </Stack>
      <Typography variant="body2">{stateText(state, device.status !== 'offline')}</Typography>
      {mine?.error && state !== 'updated' && <Typography variant="body2" sx={{ display: 'block', mt: 0.5, fontWeight: 600 }}>The TV says: {mine.error}</Typography>}
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
        Sent {formatRelative(campaign.startedAt ?? campaign.createdAt)} · <Link component={RouterLink} to={`/ota/campaigns/${campaign.id}`}>Details</Link>
      </Typography>
    </Alert>
  );
}

/** Pick a launcher build and install it on this TV now: no campaign, no update window. */
export function InstallBuildBox({ device }: { device: Device }) {
  const builds = useBuilds();
  const campaigns = useCampaigns();
  const { installOnDevice } = useOtaMutations();
  const [buildId, setBuildId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const current = device.launcherVersionCode;
  const newer = useMemo(() => (builds.data ?? []).filter((b) => current === null || b.versionCode > current), [builds.data, current]);
  // The latest pick for this TV that is still going, or finished in the last day.
  const pick = useMemo(() => (campaigns.data ?? [])
    .filter((c) => c.device?.id === device.id && c.status !== 'cancelled' && c.status !== 'draft')
    .filter((c) => c.status !== 'completed' || Date.now() - Date.parse(c.completedAt ?? c.updatedAt) < 86_400_000)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0], [campaigns.data, device.id]);
  const chosen = newer.some((b) => b.id === buildId) ? buildId : (newer[0]?.id ?? '');

  const send = async () => {
    setError(null);
    try {
      await installOnDevice.mutateAsync({ deviceId: device.id, buildId: chosen });
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Box>
      <Typography variant="subtitle2" sx={{ mb: 1 }}>Install a launcher version</Typography>
      <Stack spacing={1.5}>
        <Typography variant="body2" color="text.secondary">
          This TV runs Hotel Launcher {device.launcherVersion || 'of an unknown version'}{current !== null ? ` (code ${current})` : ''}.
        </Typography>
        {pick && <PickStatus device={device} campaign={pick} />}
        {!device.hotelId ? (
          <Typography variant="body2" color="text.secondary">Add this TV to a hotel first.</Typography>
        ) : builds.isLoading ? null : newer.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            No newer build to install. Builds are listed under <Link component={RouterLink} to="/ota">Launcher updates</Link>.
          </Typography>
        ) : (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' } }}>
            <TextField select size="small" label="Build" value={chosen} onChange={(e) => setBuildId(e.target.value)} sx={{ minWidth: 220 }}>
              {newer.map((b) => <MenuItem key={b.id} value={b.id}>{buildLabel(b)}</MenuItem>)}
            </TextField>
            <Button variant="contained" startIcon={<SystemUpdateAltOutlined />} loading={installOnDevice.isPending} disabled={!chosen} onClick={() => void send()}>
              Install now
            </Button>
          </Stack>
        )}
        {error && <Alert severity="error">{error}</Alert>}
        <Typography variant="caption" color="text.secondary">
          Only this TV gets it, at any time of day. An online TV goes to its home screen and installs right away, even if a guest is using it; an offline one installs when it connects again. If the TV cannot install by itself, it shows an Install screen to press on the remote. Android cannot go back to an older version, so only newer builds are listed.
        </Typography>
      </Stack>
    </Box>
  );
}
