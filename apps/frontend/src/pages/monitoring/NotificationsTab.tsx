import { useState } from 'react';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  Chip,
  IconButton,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import SendOutlined from '@mui/icons-material/SendOutlined';
import type { NotificationChannel, NotificationDelivery } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useChannels, useDeliveries, useMonitoringMutations } from '../../hooks/monitoringQueries';
import { formatDateTime, formatRelative } from '../../utils/format';
import { ChannelDialog } from './ChannelDialog';

const SEVERITY_TEXT = { info: 'All alerts', warning: 'Warnings and up', critical: 'Critical only' } as const;
const EVENT_TEXT: Record<NotificationDelivery['event'], string> = { raised: 'Raised', resolved: 'Resolved', test: 'Test' };

function DeliveryChip({ status }: { status: 'sent' | 'failed' }) {
  return <Chip size="small" variant="outlined" color={status === 'sent' ? 'success' : 'error'} label={status === 'sent' ? 'Sent' : 'Failed'} />;
}

function DeliveriesCard({ channels }: { channels: NotificationChannel[] }) {
  const [channelId, setChannelId] = useState('');
  const deliveries = useDeliveries(channelId);
  return (
    <Card>
      <CardHeader
        title="Recent deliveries"
        subheader="Kept for 30 days. Failed deliveries were tried 3 times over about a minute."
        action={
          <TextField select size="small" label="Channel" value={channelId} onChange={(e) => setChannelId(e.target.value)} sx={{ minWidth: 200 }} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
            <MenuItem value="">All channels</MenuItem>
            {channels.map((c) => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
          </TextField>
        }
      />
      <QueryState isLoading={deliveries.isLoading} error={deliveries.error} onRetry={() => void deliveries.refetch()}>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>When</TableCell>
                <TableCell>Channel</TableCell>
                <TableCell>Event</TableCell>
                <TableCell>Alert</TableCell>
                <TableCell>Result</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {deliveries.data?.map((d) => (
                <TableRow key={d.id}>
                  <TableCell title={formatDateTime(d.createdAt)} sx={{ whiteSpace: 'nowrap' }}>{formatRelative(d.createdAt)}</TableCell>
                  <TableCell>{d.channelName}</TableCell>
                  <TableCell>{EVENT_TEXT[d.event]}</TableCell>
                  <TableCell>{d.alertMessage ?? (d.event === 'test' ? 'Test message' : 'Alert deleted')}</TableCell>
                  <TableCell>
                    <DeliveryChip status={d.status} />
                    {d.error && <Typography variant="caption" color="error" sx={{ display: 'block' }}>{d.error}{d.attempts > 1 ? ` (${d.attempts} tries)` : ''}</Typography>}
                  </TableCell>
                </TableRow>
              ))}
              {deliveries.data?.length === 0 && <TableRow><TableCell colSpan={5} sx={{ py: 4, textAlign: 'center', color: 'text.secondary' }}>Nothing sent yet.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </TableContainer>
      </QueryState>
    </Card>
  );
}

export function NotificationsTab() {
  const { can } = useAuth();
  const manage = can('monitoring.manage');
  const channels = useChannels();
  const { testChannel, removeChannel } = useMonitoringMutations();
  const [editing, setEditing] = useState<NotificationChannel | null | 'new'>(null);
  const [deleting, setDeleting] = useState<NotificationChannel | null>(null);
  const [result, setResult] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);
  const list = channels.data ?? [];

  const test = async (c: NotificationChannel) => {
    setResult(null);
    try {
      const d = await testChannel.mutateAsync(c.id);
      setResult(d.status === 'sent' ? { severity: 'success', text: `Sent a test message to ${c.name}.` } : { severity: 'error', text: `${c.name}: ${d.error ?? 'not delivered'}` });
    } catch (err) {
      setResult({ severity: 'error', text: errorMessage(err) });
    }
  };

  return (
    <Stack spacing={2}>
      <Card>
        <CardHeader
          title="Channels"
          subheader="Where alerts are sent as they are raised: a webhook (chat tools, ticketing, paging) or email."
          action={manage && <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing('new')}>Add channel</Button>}
        />
        {result && <CardContent sx={{ pt: 0 }}><Alert severity={result.severity} onClose={() => setResult(null)}>{result.text}</Alert></CardContent>}
        <QueryState isLoading={channels.isLoading} error={channels.error} onRetry={() => void channels.refetch()}>
          {list.length === 0 ? (
            <CardContent sx={{ py: 5, textAlign: 'center', color: 'text.secondary' }}>No channels yet. Alerts only show in the web admin until you add one.</CardContent>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Channel</TableCell>
                    <TableCell>Sends</TableCell>
                    <TableCell>Hotels</TableCell>
                    <TableCell>Last delivery</TableCell>
                    {manage && <TableCell align="right">Actions</TableCell>}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {list.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell>
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>{c.name}</Typography>
                          {!c.enabled && <Chip size="small" label="Off" />}
                        </Stack>
                        <Typography variant="caption" color="text.secondary" sx={{ wordBreak: 'break-all' }}>
                          {c.kind === 'webhook' ? `Webhook · ${c.url}` : `Email · ${c.emails.join(', ')}`}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        {SEVERITY_TEXT[c.minSeverity]}
                        {c.notifyResolved && <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>and when resolved</Typography>}
                      </TableCell>
                      <TableCell>{c.hotels.length ? c.hotels.map((h) => h.name).join(', ') : 'Every hotel'}</TableCell>
                      <TableCell>
                        {c.lastDelivery ? (
                          <>
                            <DeliveryChip status={c.lastDelivery.status} />
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }} title={formatDateTime(c.lastDelivery.at)}>{formatRelative(c.lastDelivery.at)}</Typography>
                          </>
                        ) : '—'}
                      </TableCell>
                      {manage && (
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          <Tooltip title="Send a test message">
                            <span><IconButton aria-label={`Test ${c.name}`} onClick={() => void test(c)} disabled={testChannel.isPending}><SendOutlined fontSize="small" /></IconButton></span>
                          </Tooltip>
                          <Tooltip title="Edit"><IconButton aria-label={`Edit ${c.name}`} onClick={() => setEditing(c)}><EditOutlined fontSize="small" /></IconButton></Tooltip>
                          <Tooltip title="Delete"><IconButton aria-label={`Delete ${c.name}`} onClick={() => setDeleting(c)}><DeleteOutlined fontSize="small" /></IconButton></Tooltip>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </QueryState>
      </Card>
      <DeliveriesCard channels={list} />
      <ChannelDialog open={editing !== null} channel={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={deleting !== null}
        title={`Delete ${deleting?.name}?`}
        message="Alerts stop going to this channel. Its delivery history is deleted too."
        confirmLabel="Delete"
        destructive
        onConfirm={() => removeChannel.mutateAsync(deleting!.id)}
        onClose={() => setDeleting(null)}
      />
    </Stack>
  );
}
