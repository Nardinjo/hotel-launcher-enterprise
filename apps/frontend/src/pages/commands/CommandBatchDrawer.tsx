import { useEffect, useState } from 'react';
import { Box, Button, Divider, Drawer, IconButton, LinearProgress, List, ListItem, ListItemText, MenuItem, Stack, TextField, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { COMMAND_STATUSES, type CommandBatch, type CommandStatus } from '@hle/shared';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { CommandStatusChip } from '../../components/fleet/CommandStatusChip';
import { useAuth } from '../../context/AuthContext';
import { useBatchCommands, useCommandBatch, useCommandMutations } from '../../hooks/commandQueries';
import { COMMAND_STATUS_LABEL, describeCommand, pendingCount } from '../../utils/commands';
import { formatDateTime, formatRelative } from '../../utils/format';

const PAGE_SIZE = 50;

/** Done / failed / waiting as one bar plus a sentence; failures are never shown by colour alone. */
export function BatchProgress({ batch }: { batch: CommandBatch }) {
  const c = batch.counts;
  const finished = batch.total - pendingCount(batch);
  const parts = [
    c.succeeded && `${c.succeeded} done`,
    c.failed && `${c.failed} failed`,
    pendingCount(batch) && `${pendingCount(batch)} waiting`,
    c.expired && `${c.expired} expired`,
    c.cancelled && `${c.cancelled} cancelled`,
  ].filter(Boolean);
  return (
    <Box sx={{ minWidth: 160 }}>
      <LinearProgress
        variant="determinate"
        value={batch.total ? (finished / batch.total) * 100 : 0}
        color={c.failed || c.expired ? 'warning' : 'primary'}
        sx={{ height: 6, borderRadius: 3, mb: 0.5 }}
        aria-label={`${finished} of ${batch.total} finished`}
      />
      <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
        {parts.join(' · ') || 'Nothing to send'}
      </Typography>
    </Box>
  );
}

export function CommandBatchDrawer({ batchId, onClose, onOpenDevice }: { batchId: string | null; onClose: () => void; onOpenDevice: (id: string) => void }) {
  const { can } = useAuth();
  const batch = useCommandBatch(batchId);
  const [status, setStatus] = useState<CommandStatus | ''>('');
  const [page, setPage] = useState(1);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const { cancel } = useCommandMutations();
  useEffect(() => { setStatus(''); setPage(1); }, [batchId]);
  const commands = useBatchCommands(batchId, status || undefined, page, PAGE_SIZE);
  const b = batch.data;
  const totalPages = commands.data?.meta.totalPages ?? 1;

  return (
    <Drawer anchor="right" open={!!batchId} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 520 } } } }}>
      <Stack direction="row" sx={{ alignItems: 'center', px: 2.5, py: 2 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="h6" component="h2" noWrap>{b ? describeCommand(b.type, b.payload) : 'Command'}</Typography>
          {b && <Typography variant="body2" color="text.secondary" noWrap>{b.targetLabel}</Typography>}
        </Box>
        <IconButton aria-label="Close" onClick={onClose}><CloseIcon /></IconButton>
      </Stack>
      <Divider />
      <Box sx={{ p: 2.5, overflowY: 'auto' }}>
        <QueryState isLoading={batch.isLoading} error={batch.error} onRetry={() => void batch.refetch()}>
          {b && (
            <Stack spacing={3}>
              <Box>
                <BatchProgress batch={b} />
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
                  Sent {formatDateTime(b.createdAt)}{b.createdBy ? ` by ${b.createdBy}` : ''}. {b.counts.queued > 0 ? `Offline TVs get it if they reconnect before ${formatDateTime(b.expiresAt)}.` : ''}
                </Typography>
                {can('devices.command') && b.counts.queued > 0 && (
                  <Button variant="outlined" sx={{ mt: 1.5 }} onClick={() => setConfirmCancel(true)}>Cancel for {b.counts.queued} waiting {b.counts.queued === 1 ? 'TV' : 'TVs'}</Button>
                )}
              </Box>
              <Box>
                <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                  <Typography variant="subtitle2">TVs</Typography>
                  <TextField select size="small" label="Status" value={status} onChange={(e) => { setStatus(e.target.value as CommandStatus | ''); setPage(1); }} sx={{ minWidth: 170 }} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
                    <MenuItem value="">All ({b.total})</MenuItem>
                    {COMMAND_STATUSES.filter((s) => b.counts[s] > 0 || s === status).map((s) => <MenuItem key={s} value={s}>{COMMAND_STATUS_LABEL[s]} ({b.counts[s]})</MenuItem>)}
                  </TextField>
                </Stack>
                <QueryState isLoading={commands.isLoading} error={commands.error} onRetry={() => void commands.refetch()}>
                  <List dense disablePadding>
                    {commands.data?.data.map((c) => (
                      <ListItem key={c.id} disableGutters divider secondaryAction={<CommandStatusChip status={c.status} />} sx={{ pr: 14 }}>
                        <ListItemText
                          primary={<Box component="button" type="button" onClick={() => onOpenDevice(c.deviceId)} sx={{ all: 'unset', cursor: 'pointer', fontWeight: 600, '&:hover, &:focus-visible': { textDecoration: 'underline' } }}>{c.deviceName ?? 'Removed TV'}</Box>}
                          secondary={[c.roomNumber && `Room ${c.roomNumber}`, c.message, c.completedAt ? formatRelative(c.completedAt) : null].filter(Boolean).join(' · ') || undefined}
                        />
                      </ListItem>
                    ))}
                  </List>
                  {commands.data?.data.length === 0 && <Typography variant="body2" color="text.secondary">No TVs with this status.</Typography>}
                  {totalPages > 1 && (
                    <Stack direction="row" spacing={1} sx={{ mt: 1, alignItems: 'center' }}>
                      <Button size="small" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
                      <Typography variant="caption" color="text.secondary">Page {page} of {totalPages}</Typography>
                      <Button size="small" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
                    </Stack>
                  )}
                </QueryState>
              </Box>
            </Stack>
          )}
        </QueryState>
      </Box>
      {b && (
        <ConfirmDialog
          open={confirmCancel}
          title="Cancel this command?"
          message={`${b.counts.queued} ${b.counts.queued === 1 ? 'TV has' : 'TVs have'} not received it yet and won't. TVs that already got it are not affected.`}
          confirmLabel="Cancel command"
          onConfirm={() => cancel.mutateAsync(b.id)}
          onClose={() => setConfirmCancel(false)}
        />
      )}
    </Drawer>
  );
}
