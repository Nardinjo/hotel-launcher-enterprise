import { useState } from 'react';
import {
  Alert, Box, Button, Chip, Divider, Drawer, IconButton, LinearProgress, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { DeviceStatusChip } from '../../components/fleet/DeviceStatusChip';
import { useAuth } from '../../context/AuthContext';
import { useMessage, useMessageMutations, useMessageRecipients } from '../../hooks/messageQueries';
import { formatDateTime, formatRelative } from '../../utils/format';
import { STATUS_COLORS, STATUS_LABELS, deliveryText } from '../../utils/messages';
import { MessagePreview } from './MessagePreview';
import { SpacerRow, useVirtualRows } from '../../components/VirtualRows';

/** One message: its text, where it went, and per TV whether it arrived and was read. Refreshes live. */
export function MessageDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { can } = useAuth();
  const message = useMessage(id);
  const recipients = useMessageRecipients(id);
  const recipientRows = recipients.data ?? [];
  const virtual = useVirtualRows(recipientRows.length, 69);
  const { withdraw } = useMessageMutations();
  const [confirm, setConfirm] = useState(false);
  const m = message.data;
  const mayWithdraw = !!m && (m.status === 'sent' || m.status === 'scheduled') && can('messages.send') && (m.kind !== 'emergency' || can('messages.emergency'));

  return (
    <Drawer anchor="right" open={!!id} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 560 } } } }}>
      <Stack direction="row" sx={{ alignItems: 'center', px: 2.5, py: 2, gap: 1 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="h6" component="h2" noWrap>{m?.title ?? 'Message'}</Typography>
          {m && <Typography variant="body2" color="text.secondary" noWrap>{m.hotelName} · {m.audienceLabel}</Typography>}
        </Box>
        <IconButton aria-label="Close" onClick={onClose}><CloseIcon /></IconButton>
      </Stack>
      <Divider />
      <Box sx={{ p: 2.5, overflowY: 'auto' }}>
        <QueryState isLoading={message.isLoading} error={message.error} onRetry={() => void message.refetch()}>
          {m && (
            <Stack spacing={2.5}>
              <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
                {m.kind === 'emergency' && <Chip size="small" color="error" label="Emergency" />}
                <Chip size="small" color={STATUS_COLORS[m.status]} variant={m.status === 'sent' ? 'filled' : 'outlined'} label={STATUS_LABELS[m.status]} />
                <Typography variant="body2" color="text.secondary">{deliveryText(m.status, m.counts)}</Typography>
              </Stack>
              {m.counts.tvs > 0 && (
                <Box>
                  <LinearProgress variant="buffer" value={(m.counts.read / m.counts.tvs) * 100} valueBuffer={(m.counts.delivered / m.counts.tvs) * 100} aria-label="Delivered and read" />
                  <Typography variant="caption" color="text.secondary">{m.counts.delivered} delivered · {m.counts.read} read · {m.counts.tvs} {m.counts.tvs === 1 ? 'TV' : 'TVs'}</Typography>
                </Box>
              )}
              {m.counts.roomsWithoutTv > 0 && (
                <Alert severity="warning">{m.counts.roomsWithoutTv} {m.counts.roomsWithoutTv === 1 ? 'room has' : 'rooms have'} no TV, so {m.counts.roomsWithoutTv === 1 ? 'it' : 'they'} did not get the message.</Alert>
              )}
              <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 2, rowGap: 0.5 }}>
                {([
                  m.status === 'scheduled' ? ['Sends', formatDateTime(m.sendAt)] : ['Sent', formatDateTime(m.sentAt)],
                  [m.status === 'expired' ? 'Expired' : 'Expires', formatDateTime(m.expiresAt)],
                  ['By', m.createdBy ?? 'Deleted user'],
                  ...(m.withdrawnAt ? [['Withdrawn', `${formatDateTime(m.withdrawnAt)}${m.withdrawnBy ? ` by ${m.withdrawnBy}` : ''}`]] : []),
                ] as [string, string][]).map(([k, v]) => (
                  <Box key={k} sx={{ display: 'contents' }}>
                    <Typography component="dt" variant="body2" color="text.secondary">{k}</Typography>
                    <Typography component="dd" variant="body2" sx={{ m: 0 }}>{v}</Typography>
                  </Box>
                ))}
              </Box>
              <MessagePreview content={m} />
              {mayWithdraw && (
                <Button variant="outlined" color="error" onClick={() => setConfirm(true)} sx={{ alignSelf: 'flex-start' }}>
                  {m.status === 'scheduled' ? 'Cancel sending' : m.kind === 'emergency' ? 'End emergency broadcast' : 'Withdraw from TVs'}
                </Button>
              )}
              <Box>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>TVs</Typography>
                <QueryState isLoading={recipients.isLoading} error={recipients.error} onRetry={() => void recipients.refetch()}>
                  {recipients.data && recipients.data.length === 0 && (
                    <Typography variant="body2" color="text.secondary">{m.status === 'scheduled' ? 'TVs are chosen when it is sent.' : 'No TVs.'}</Typography>
                  )}
                  {recipients.data && recipients.data.length > 0 && (
                    <TableContainer ref={virtual.scrollRef} sx={{ border: 1, borderColor: 'divider', borderRadius: 1, maxHeight: virtual.maxHeight }}>
                      <Table size="small" stickyHeader={virtual.virtual} {...virtual.tableProps}>
                        <TableHead>
                          <TableRow>
                            <TableCell>Room</TableCell>
                            <TableCell>TV</TableCell>
                            <TableCell>Delivered</TableCell>
                            <TableCell>Read</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          <SpacerRow height={virtual.padTop} colSpan={4} />
                          {virtual.indexes.map((i) => recipientRows[i]!).map((r, n) => (
                            <TableRow key={r.deviceId} ref={virtual.measure} data-index={virtual.indexes[n]}>
                              <TableCell>
                                <Typography variant="body2">{r.roomNumber ?? '—'}</Typography>
                                {r.guestName && (
                                  <Typography variant="caption" color="text.secondary">{r.guestName}{r.checkedOut ? ' · checked out' : ''}</Typography>
                                )}
                              </TableCell>
                              <TableCell>
                                <Typography variant="body2" sx={{ mb: 0.5 }}>{r.deviceName}</Typography>
                                <DeviceStatusChip status={r.deviceStatus} />
                              </TableCell>
                              <TableCell>{r.deliveredAt ? formatRelative(r.deliveredAt) : '—'}</TableCell>
                              <TableCell>{r.readAt ? formatRelative(r.readAt) : '—'}</TableCell>
                            </TableRow>
                          ))}
                          <SpacerRow height={virtual.padBottom} colSpan={4} />
                        </TableBody>
                      </Table>
                    </TableContainer>
                  )}
                </QueryState>
              </Box>
            </Stack>
          )}
        </QueryState>
      </Box>
      <ConfirmDialog
        open={confirm}
        title={m?.status === 'scheduled' ? 'Cancel this message?' : m?.kind === 'emergency' ? 'End the emergency broadcast?' : 'Withdraw this message?'}
        message={m?.status === 'scheduled' ? 'It will not be sent.' : 'TVs remove it within a few seconds. Delivery and read history is kept.'}
        confirmLabel={m?.status === 'scheduled' ? 'Cancel sending' : m?.kind === 'emergency' ? 'End broadcast' : 'Withdraw'}
        destructive
        onConfirm={() => withdraw.mutateAsync(m!.id)}
        onClose={() => setConfirm(false)}
      />
    </Drawer>
  );
}
