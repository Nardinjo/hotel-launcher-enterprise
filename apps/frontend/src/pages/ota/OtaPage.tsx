import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Card, CardContent, IconButton, Tab, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs, Tooltip, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import type { LauncherBuild } from '@hle/shared';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useBuilds, useCampaigns, useOtaMutations } from '../../hooks/otaQueries';
import { formatBytes, formatDateTime, formatRelative } from '../../utils/format';
import { BuildUploadDialog } from './BuildUploadDialog';
import { CampaignDialog } from './CampaignDialog';
import { CampaignStatusChip, OtaProgressBar, windowText } from './otaStatus';

type OtaTab = 'campaigns' | 'builds';

function CampaignsTab() {
  const campaigns = useCampaigns();
  const navigate = useNavigate();
  const list = campaigns.data ?? [];
  return (
    <QueryState isLoading={campaigns.isLoading} error={campaigns.error} onRetry={() => void campaigns.refetch()}>
      {list.length === 0 ? (
        <Card><CardContent sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>No campaigns yet. Upload a launcher build, then start a campaign to send it to TVs.</CardContent></Card>
      ) : (
        <Card>
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Campaign</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Hotels</TableCell>
                  <TableCell>Rollout</TableCell>
                  <TableCell sx={{ minWidth: 200 }}>Progress</TableCell>
                  <TableCell>Started</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {list.map((c) => (
                  <TableRow key={c.id} hover sx={{ cursor: 'pointer' }} onClick={() => void navigate(`/ota/campaigns/${c.id}`)}>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{c.name}</Typography>
                      <Typography variant="caption" color="text.secondary">Launcher {c.buildVersionName || c.buildVersionCode} · {windowText(c.windowStart, c.windowEnd)}</Typography>
                    </TableCell>
                    <TableCell><CampaignStatusChip status={c.status} /></TableCell>
                    <TableCell>
                      {c.hotels.map((h) => h.name).join(', ')}
                      {c.device && <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Only TV {c.device.name}</Typography>}
                      {c.tags.length > 0 && <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Tagged {c.tags.join(', ')}</Typography>}
                    </TableCell>
                    <TableCell>{c.rolloutPercent}%</TableCell>
                    <TableCell><OtaProgressBar progress={c.progress} compact /></TableCell>
                    <TableCell>{c.startedAt ? formatRelative(c.startedAt) : '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Card>
      )}
    </QueryState>
  );
}

function BuildsTab({ editable }: { editable: boolean }) {
  const builds = useBuilds();
  const { removeBuild } = useOtaMutations();
  const [deleting, setDeleting] = useState<LauncherBuild | null>(null);
  const list = builds.data ?? [];
  return (
    <QueryState isLoading={builds.isLoading} error={builds.error} onRetry={() => void builds.refetch()}>
      {list.length === 0 ? (
        <Card><CardContent sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>No launcher builds yet. Upload a release APK of Hotel Launcher.</CardContent></Card>
      ) : (
        <Card>
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Version</TableCell>
                  <TableCell>Android</TableCell>
                  <TableCell align="right">Size</TableCell>
                  <TableCell align="right">TVs on it</TableCell>
                  <TableCell>Uploaded</TableCell>
                  {editable && <TableCell padding="checkbox" />}
                </TableRow>
              </TableHead>
              <TableBody>
                {list.map((b) => (
                  <TableRow key={b.id}>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{b.versionName || b.versionCode}</Typography>
                      <Typography variant="caption" color="text.secondary">Code {b.versionCode}</Typography>
                      {b.notes && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, whiteSpace: 'pre-line' }}>{b.notes}</Typography>}
                    </TableCell>
                    <TableCell>{b.minSdk ? `API ${b.minSdk}+` : 'Any'}</TableCell>
                    <TableCell align="right">
                      <Typography variant="body2">{formatBytes(b.sizeBytes)}</Typography>
                      <Tooltip title={`SHA-256 ${b.sha256}`}><Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>{b.sha256.slice(0, 12)}</Typography></Tooltip>
                    </TableCell>
                    <TableCell align="right">{b.deviceCount}</TableCell>
                    <TableCell>
                      <Typography variant="body2">{formatDateTime(b.uploadedAt)}</Typography>
                      {b.uploadedBy && <Typography variant="caption" color="text.secondary">{b.uploadedBy}</Typography>}
                    </TableCell>
                    {editable && (
                      <TableCell padding="checkbox">
                        <Tooltip title={b.campaignCount ? 'Delete its campaigns first' : 'Delete this build'}>
                          <span>
                            <IconButton aria-label={`Delete build ${b.versionName || b.versionCode}`} disabled={b.campaignCount > 0} onClick={() => setDeleting(b)}><DeleteOutlined /></IconButton>
                          </span>
                        </Tooltip>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </Card>
      )}
      <ConfirmDialog
        open={!!deleting}
        title={`Delete launcher ${deleting?.versionName || deleting?.versionCode}?`}
        message="The APK is deleted from the server. TVs that run it keep running it."
        confirmLabel="Delete"
        destructive
        onConfirm={() => removeBuild.mutateAsync(deleting!.id)}
        onClose={() => setDeleting(null)}
      />
    </QueryState>
  );
}

export function OtaPage() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab: OtaTab = params.get('tab') === 'builds' ? 'builds' : 'campaigns';
  const builds = useBuilds();
  const [uploading, setUploading] = useState(false);
  const [creating, setCreating] = useState(false);
  const editable = can('ota.manage');
  return (
    <>
      <PageHeader
        title="Launcher updates"
        subtitle="Update Hotel Launcher on the TVs over the air. Upload a build, then roll it out with a campaign: a few TVs first, inside each hotel's quiet hours."
        actions={editable && (
          <>
            <Button startIcon={<UploadFileOutlined />} onClick={() => setUploading(true)}>Upload build</Button>
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)} disabled={!builds.data?.length}>New campaign</Button>
          </>
        )}
      />
      <Tabs value={tab} onChange={(_e, v: OtaTab) => setParams(v === 'campaigns' ? {} : { tab: v }, { replace: true })} sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Tab value="campaigns" label="Campaigns" />
        <Tab value="builds" label={`Builds${builds.data ? ` (${builds.data.length})` : ''}`} />
      </Tabs>
      {tab === 'campaigns' ? <CampaignsTab /> : <BuildsTab editable={editable} />}
      <BuildUploadDialog open={uploading} onClose={() => setUploading(false)} />
      <CampaignDialog open={creating} campaign={null} builds={builds.data ?? []} onClose={() => setCreating(false)} />
    </>
  );
}
