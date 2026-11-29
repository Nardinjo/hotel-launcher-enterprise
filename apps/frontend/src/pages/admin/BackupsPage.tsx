import { useState } from 'react';
import { Alert, Button, Card, CardContent, Chip, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography } from '@mui/material';
import BackupOutlined from '@mui/icons-material/BackupOutlined';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import type { Backup, BackupKind } from '@hle/shared';
import { Link as RouterLink } from 'react-router-dom';
import { errorMessage } from '../../api/client';
import { backupsApi } from '../../api/admin';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useBackupMutations, useBackups, useSettings } from '../../hooks/adminQueries';
import { formatBytes, formatDateTime } from '../../utils/format';
import { CreateBackupDialog, RestoreDialog, UploadBackupDialog } from './BackupDialogs';

const KIND: Record<BackupKind, string> = { manual: 'Manual', scheduled: 'Daily', pre_restore: 'Before restore', uploaded: 'Uploaded' };

function ScheduleNote() {
  const settings = useSettings();
  const s = settings.data?.settings;
  if (!s) return null;
  return (
    <Typography variant="body2" color="text.secondary">
      {s.dailyBackup
        ? `A backup is taken every day at ${String(s.backupHourUtc).padStart(2, '0')}:00 UTC and the newest ${s.backupsToKeep} daily backups are kept.`
        : 'Daily backups are off.'}{' '}
      <RouterLink to="/admin/settings">Change in settings</RouterLink>
    </Typography>
  );
}

export function BackupsPage() {
  const { can } = useAuth();
  const backups = useBackups();
  const { remove } = useBackupMutations();
  const canRestore = can('system.maintenance');
  const [creating, setCreating] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [restoring, setRestoring] = useState<Backup | null>(null);
  const [deleting, setDeleting] = useState<Backup | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const download = (b: Backup) => {
    setDownloadError(null);
    backupsApi.download(b).catch((err: unknown) => setDownloadError(errorMessage(err)));
  };

  return (
    <>
      <PageHeader
        title="Backups"
        subtitle="Copies of the whole database, to recover from a mistake or move to a new server."
        actions={
          <Stack direction="row" spacing={1}>
            <Button variant="outlined" startIcon={<UploadFileOutlined />} onClick={() => setUploading(true)}>Upload</Button>
            <Button variant="contained" startIcon={<BackupOutlined />} onClick={() => setCreating(true)}>Back up now</Button>
          </Stack>
        }
      />
      <Stack spacing={2}>
        {can('settings.read') && <ScheduleNote />}
        {!canRestore && <Alert severity="info">Restoring a backup also needs the maintenance permission.</Alert>}
        {downloadError && <Alert severity="error" onClose={() => setDownloadError(null)}>{downloadError}</Alert>}
        <QueryState isLoading={backups.isLoading} error={backups.error} onRetry={() => void backups.refetch()}>
          <Card>
            <TableContainer>
              <Table size="small" aria-label="Backups">
                <TableHead>
                  <TableRow>
                    <TableCell>Taken</TableCell>
                    <TableCell>Kind</TableCell>
                    <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>Contents</TableCell>
                    <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }} align="right">Size</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {backups.data?.map((b) => (
                    <TableRow key={b.id}>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{formatDateTime(b.createdAt)}</Typography>
                        {b.note && <Typography variant="caption" color="text.secondary" component="div">{b.note}</Typography>}
                        <Typography variant="caption" color="text.secondary" component="div">{b.createdBy ? `By ${b.createdBy}` : 'Automatic'}</Typography>
                      </TableCell>
                      <TableCell><Chip size="small" variant="outlined" label={KIND[b.kind]} /></TableCell>
                      <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>
                        <Typography variant="body2">{b.rows.toLocaleString()} rows in {b.tables} tables</Typography>
                        <Typography variant="caption" color="text.secondary">{b.databaseClient === 'postgres' ? 'PostgreSQL' : 'SQLite'}, schema {b.schemaVersion}</Typography>
                      </TableCell>
                      <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' }, whiteSpace: 'nowrap' }} align="right">{formatBytes(b.sizeBytes)}</TableCell>
                      <TableCell align="right">
                        <Stack direction="row" spacing={0.5} sx={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                          <Button size="small" onClick={() => download(b)}>Download</Button>
                          {canRestore && (
                            <Tooltip title={b.restorable ? '' : 'Made by a different database type or platform version'}>
                              <span><Button size="small" color="warning" disabled={!b.restorable} onClick={() => setRestoring(b)}>Restore</Button></span>
                            </Tooltip>
                          )}
                          <Button size="small" color="error" onClick={() => setDeleting(b)}>Delete</Button>
                        </Stack>
                      </TableCell>
                    </TableRow>
                  ))}
                  {backups.data?.length === 0 && (
                    <TableRow><TableCell colSpan={5} sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>No backups yet. Take one now, before making big changes.</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>
        </QueryState>
        <Card variant="outlined">
          <CardContent>
            <Typography variant="subtitle2" gutterBottom>Keep a copy somewhere else</Typography>
            <Typography variant="body2" color="text.secondary">Backups are stored on this server. Download one regularly and keep it off the server, so a lost disk does not take the backups with it.</Typography>
          </CardContent>
        </Card>
      </Stack>
      <CreateBackupDialog open={creating} onClose={() => setCreating(false)} />
      <UploadBackupDialog open={uploading} onClose={() => setUploading(false)} />
      <RestoreDialog backup={restoring} onClose={() => setRestoring(null)} />
      <ConfirmDialog
        open={!!deleting}
        title="Delete this backup?"
        message={`The backup from ${deleting ? formatDateTime(deleting.createdAt) : ''} is deleted from the server. This cannot be undone.`}
        confirmLabel="Delete backup"
        destructive
        onConfirm={() => remove.mutateAsync(deleting!.id)}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}
