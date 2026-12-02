import { useState } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom';
import {
  Alert, Box, Button, Card, CardContent, Chip, Link, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { OTA_DEVICE_STATES, type OtaCampaign, type OtaCampaignAction, type OtaDeviceState } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useBuilds, useCampaign, useCampaignDevices, useOtaMutations } from '../../hooks/otaQueries';
import { formatDateTime, formatRelative } from '../../utils/format';
import { CampaignDialog } from './CampaignDialog';
import { CampaignStatusChip, OtaDeviceChip, OtaProgressBar, deviceStateLabel, nextStage, windowText } from './otaStatus';
import { SpacerRow, useVirtualRows } from '../../components/VirtualRows';

const ACTIONS: { action: OtaCampaignAction; label: string; when: OtaCampaign['status'][]; variant: 'contained' | 'text'; color?: 'error' }[] = [
  { action: 'start', label: 'Start', when: ['draft'], variant: 'contained' },
  { action: 'pause', label: 'Pause', when: ['running'], variant: 'text' },
  { action: 'resume', label: 'Resume', when: ['paused'], variant: 'contained' },
  { action: 'cancel', label: 'Cancel campaign', when: ['draft', 'running', 'paused'], variant: 'text', color: 'error' },
];

function DevicesCard({ campaign }: { campaign: OtaCampaign }) {
  const [state, setState] = useState<OtaDeviceState | ''>('');
  const devices = useCampaignDevices(campaign.id, state || undefined);
  const rows = devices.data ?? [];
  const virtual = useVirtualRows(rows.length, 57);
  return (
    <Card>
      <CardContent>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ mb: 2, alignItems: { md: 'center' }, justifyContent: 'space-between' }}>
          <Typography variant="h6">TVs reached</Typography>
          <ToggleButtonGroup size="small" exclusive value={state} onChange={(_e, v: OtaDeviceState | '' | null) => setState(v ?? '')}>
            <ToggleButton value="">All</ToggleButton>
            {OTA_DEVICE_STATES.map((s) => <ToggleButton key={s} value={s}>{deviceStateLabel(s)}</ToggleButton>)}
          </ToggleButtonGroup>
        </Stack>
        {rows.some((r) => r.state === 'needs_device_owner') && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            Some TVs cannot update by themselves yet. Run the TV installer on each of them once (it also updates them) and press OK on the TV when it asks to allow Hotel Launcher. After that, updates from here install by themselves.
          </Alert>
        )}
        <QueryState isLoading={devices.isLoading} error={devices.error} onRetry={() => void devices.refetch()}>
          {rows.length === 0 ? (
            <Typography variant="body2" color="text.secondary">{state ? 'No TVs in this state.' : 'The campaign reaches no TVs yet.'}</Typography>
          ) : (
            <TableContainer ref={virtual.scrollRef} sx={{ maxHeight: virtual.maxHeight }}>
              <Table size="small" stickyHeader={virtual.virtual} {...virtual.tableProps}>
                <TableHead>
                  <TableRow>
                    <TableCell>TV</TableCell>
                    <TableCell>Hotel</TableCell>
                    <TableCell>Launcher now</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Last report</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  <SpacerRow height={virtual.padTop} colSpan={5} />
                  {virtual.indexes.map((i) => rows[i]!).map((r, n) => (
                    <TableRow key={r.deviceId} ref={virtual.measure} data-index={virtual.indexes[n]}>
                      <TableCell>
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                          <Typography variant="body2">{r.deviceName}</Typography>
                          {!r.online && <Chip size="small" label="Offline" />}
                        </Stack>
                        {r.roomNumber && <Typography variant="caption" color="text.secondary">Room {r.roomNumber}</Typography>}
                      </TableCell>
                      <TableCell>{r.hotelName}</TableCell>
                      <TableCell>{r.launcherVersion || '—'}{r.launcherVersionCode !== null && <Typography component="span" variant="caption" color="text.secondary"> (code {r.launcherVersionCode})</Typography>}</TableCell>
                      <TableCell>
                        <OtaDeviceChip state={r.state} />
                        {r.error && <Typography variant="caption" color="error" sx={{ display: 'block', mt: 0.5 }}>{r.error}</Typography>}
                      </TableCell>
                      <TableCell>{formatRelative(r.updatedAt)}</TableCell>
                    </TableRow>
                  ))}
                  <SpacerRow height={virtual.padBottom} colSpan={5} />
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </QueryState>
      </CardContent>
    </Card>
  );
}

export function CampaignPage() {
  const { campaignId = '' } = useParams();
  const navigate = useNavigate();
  const { can } = useAuth();
  const query = useCampaign(campaignId);
  const builds = useBuilds();
  const m = useOtaMutations();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<OtaCampaignAction | 'delete' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const c = query.data;
  const editable = can('ota.manage');

  const run = async (action: OtaCampaignAction) => {
    setError(null);
    try {
      await m.act.mutateAsync({ id: campaignId, action });
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const widen = async (campaign: OtaCampaign, percent: number) => {
    setError(null);
    try {
      await m.update.mutateAsync({
        id: campaign.id,
        body: {
          name: campaign.name, buildId: campaign.buildId, hotelIds: campaign.hotels.map((h) => h.id), tags: campaign.tags, rolloutPercent: percent,
          windowStart: campaign.windowStart, windowEnd: campaign.windowEnd, pauseAfterFailures: campaign.pauseAfterFailures,
        },
      });
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <QueryState isLoading={query.isLoading} error={query.error} onRetry={() => void query.refetch()}>
      {c && (
        <>
          <Link component={RouterLink} to="/ota" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, mb: 1 }}><ArrowBackIcon fontSize="small" /> Launcher updates</Link>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ mb: 2, alignItems: { md: 'flex-end' }, justifyContent: 'space-between' }}>
            <Box>
              <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                <Typography variant="h5" component="h1">{c.name}</Typography>
                <CampaignStatusChip status={c.status} />
              </Stack>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                Launcher {c.buildVersionName || c.buildVersionCode} (code {c.buildVersionCode}) · {c.hotels.map((h) => h.name).join(', ')}
                {c.device && ` · only TV ${c.device.name}`}
                {c.tags.length > 0 && ` · tagged ${c.tags.join(', ')}`} · {windowText(c.windowStart, c.windowEnd)}
              </Typography>
            </Box>
            {editable && (
              <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
                {(c.status === 'draft' || c.status === 'running' || c.status === 'paused') && <Button onClick={() => setEditing(true)}>Edit</Button>}
                {ACTIONS.filter((a) => a.when.includes(c.status)).map((a) => (
                  <Button
                    key={a.action}
                    variant={a.variant}
                    color={a.color}
                    loading={m.act.isPending && m.act.variables?.action === a.action}
                    onClick={() => (a.action === 'cancel' || a.action === 'start' ? setConfirm(a.action) : void run(a.action))}
                  >
                    {a.label}
                  </Button>
                ))}
                {(c.status === 'draft' || c.status === 'completed' || c.status === 'cancelled') && <Button color="error" onClick={() => setConfirm('delete')}>Delete</Button>}
              </Stack>
            )}
          </Stack>
          {error && <Alert severity="error" onClose={() => setError(null)} sx={{ mb: 2 }}>{error}</Alert>}
          <Stack spacing={2}>
            <Card>
              <CardContent>
                <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ mb: 2, justifyContent: 'space-between', alignItems: { md: 'center' } }}>
                  <Box>
                    <Typography variant="h6">{c.progress.updated} of {c.progress.targeted} TVs updated</Typography>
                    <Typography variant="body2" color="text.secondary">
                      Rollout {c.rolloutPercent}% of the matching TVs{c.pauseAfterFailures ? ` · pauses after ${c.pauseAfterFailures} failed` : ''}
                      {c.startedAt && ` · started ${formatDateTime(c.startedAt)}`}{c.completedAt && ` · completed ${formatDateTime(c.completedAt)}`}
                    </Typography>
                  </Box>
                  {editable && c.status === 'running' && nextStage(c.rolloutPercent) !== null && (
                    <Button variant="outlined" loading={m.update.isPending} onClick={() => void widen(c, nextStage(c.rolloutPercent)!)}>
                      Widen to {nextStage(c.rolloutPercent)}%
                    </Button>
                  )}
                </Stack>
                <OtaProgressBar progress={c.progress} />
                {c.status === 'paused' && c.pauseAfterFailures > 0 && c.progress.failed >= c.pauseAfterFailures && (
                  <Alert severity="warning" sx={{ mt: 2 }}>The campaign paused itself after {c.progress.failed} TVs failed. Check their errors below before resuming.</Alert>
                )}
              </CardContent>
            </Card>
            {c.status !== 'draft' && <DevicesCard campaign={c} />}
          </Stack>
          <CampaignDialog open={editing} campaign={c} builds={builds.data ?? []} onClose={() => setEditing(false)} />
          <ConfirmDialog
            open={confirm !== null}
            title={confirm === 'start' ? `Start ${c.name}?` : confirm === 'cancel' ? `Cancel ${c.name}?` : `Delete ${c.name}?`}
            message={
              confirm === 'start'
                ? c.progress.targeted > 0
                  ? `${c.progress.targeted} ${c.progress.targeted === 1 ? 'TV' : 'TVs'} will update to launcher ${c.buildVersionName || c.buildVersionCode} during ${windowText(c.windowStart, c.windowEnd).toLowerCase()}.`
                  : `None of the ${c.progress.notYetReached} matching TVs falls in the first ${c.rolloutPercent}% yet. Widen the rollout once it runs to reach them.`
                : confirm === 'cancel'
                  ? 'TVs that have not updated yet stop. TVs that already updated keep the new launcher.'
                  : 'The campaign and its progress are deleted. The build stays.'
            }
            confirmLabel={confirm === 'start' ? 'Start' : confirm === 'cancel' ? 'Cancel campaign' : 'Delete'}
            destructive={confirm !== 'start'}
            onConfirm={async () => {
              if (confirm === 'delete') {
                await m.remove.mutateAsync(c.id);
                void navigate('/ota');
              } else if (confirm) {
                await m.act.mutateAsync({ id: c.id, action: confirm });
              }
            }}
            onClose={() => setConfirm(null)}
          />
        </>
      )}
    </QueryState>
  );
}
