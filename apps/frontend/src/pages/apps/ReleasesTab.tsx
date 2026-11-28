import { useState } from 'react';
import { Button, Card, IconButton, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import type { AppRelease, ManagedApp } from '@hle/shared';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useAppMutations } from '../../hooks/appQueries';
import { formatDateTime } from '../../utils/format';
import { formatBytes } from '../../utils/format';
import { UploadApkDialog } from './UploadApkDialog';

export function ReleasesTab({ app, editable }: { app: ManagedApp; editable: boolean }) {
  const { removeRelease } = useAppMutations();
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState<AppRelease | null>(null);
  const usedBy = (r: AppRelease) => app.hotels.filter((h) => h.releaseId === r.id).map((h) => h.hotelName);

  return (
    <Stack spacing={2}>
      {editable && (
        <Stack direction="row">
          <Button variant="outlined" startIcon={<UploadFileOutlined />} onClick={() => setUploading(true)}>Upload new version</Button>
        </Stack>
      )}
      <Card>
        {app.releases.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ p: 3 }}>
            No uploaded versions: TVs use the copy that came installed on them. Upload an APK of {app.packageName} to install or update it on TVs.
          </Typography>
        ) : (
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Version</TableCell>
                  <TableCell>Android</TableCell>
                  <TableCell align="right">Size</TableCell>
                  <TableCell>Installed by</TableCell>
                  <TableCell>Uploaded</TableCell>
                  {editable && <TableCell padding="checkbox" />}
                </TableRow>
              </TableHead>
              <TableBody>
                {app.releases.map((r) => {
                  const users = usedBy(r);
                  return (
                    <TableRow key={r.id}>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{r.versionName || r.versionCode}</Typography>
                        <Typography variant="caption" color="text.secondary">Code {r.versionCode}</Typography>
                        {r.notes && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, whiteSpace: 'pre-line' }}>{r.notes}</Typography>}
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2">{r.minSdk ? `API ${r.minSdk}+` : 'Any'}</Typography>
                        {r.targetSdk && <Typography variant="caption" color="text.secondary">Targets API {r.targetSdk}</Typography>}
                      </TableCell>
                      <TableCell align="right">
                        <Typography variant="body2">{formatBytes(r.sizeBytes)}</Typography>
                        <Tooltip title={`SHA-256 ${r.sha256}`}><Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>{r.sha256.slice(0, 12)}</Typography></Tooltip>
                      </TableCell>
                      <TableCell>{users.length ? users.join(', ') : <Typography variant="body2" color="text.secondary">No hotel</Typography>}</TableCell>
                      <TableCell>
                        <Typography variant="body2">{formatDateTime(r.uploadedAt)}</Typography>
                        {r.uploadedBy && <Typography variant="caption" color="text.secondary">{r.uploadedBy}</Typography>}
                      </TableCell>
                      {editable && (
                        <TableCell padding="checkbox">
                          <Tooltip title={users.length ? 'Move its hotels to another version first' : 'Delete this version'}>
                            <span>
                              <IconButton aria-label={`Delete version ${r.versionName || r.versionCode}`} disabled={users.length > 0} onClick={() => setDeleting(r)}><DeleteOutlined /></IconButton>
                            </span>
                          </Tooltip>
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Card>
      <UploadApkDialog open={uploading} onClose={() => setUploading(false)} expectedPackage={app.packageName} />
      <ConfirmDialog
        open={!!deleting}
        title={`Delete version ${deleting?.versionName || deleting?.versionCode}?`}
        message="The APK file is deleted from the server. TVs that already installed it keep it."
        confirmLabel="Delete"
        destructive
        onConfirm={() => removeRelease.mutateAsync({ id: app.id, releaseId: deleting!.id })}
        onClose={() => setDeleting(null)}
      />
    </Stack>
  );
}
