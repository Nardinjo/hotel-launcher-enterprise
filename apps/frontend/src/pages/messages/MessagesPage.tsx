import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Box, Button, Card, Chip, MenuItem, Stack, Tab, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow, Tabs, TextField, Typography,
} from '@mui/material';
import SendOutlined from '@mui/icons-material/SendOutlined';
import CampaignOutlined from '@mui/icons-material/CampaignOutlined';
import type { MessageStatus } from '@hle/shared';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useHotelOptions } from '../../hooks/fleetQueries';
import { useMessages } from '../../hooks/messageQueries';
import { formatDateTime } from '../../utils/format';
import { STATUS_COLORS, STATUS_LABELS, deliveryText } from '../../utils/messages';
import { ComposeDialog, type ComposeStart } from './ComposeDialog';
import { MessageDrawer } from './MessageDrawer';
import { TemplatesTab } from './TemplatesTab';

type MessagesTab = 'sent' | 'templates';
const STATUSES: MessageStatus[] = ['scheduled', 'sent', 'expired', 'withdrawn'];

/**
 * Guest messages. The room drawer links here with ?compose=1&hotelId=…&roomId=…&room=… to write to
 * one room.
 */
export function MessagesPage() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab: MessagesTab = params.get('tab') === 'templates' ? 'templates' : 'sent';
  const [hotelId, setHotelId] = useState('');
  const [status, setStatus] = useState<MessageStatus | ''>('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [compose, setCompose] = useState<ComposeStart | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const hotels = useHotelOptions();
  const list = useMessages({ hotelId: hotelId || undefined, status: status || undefined, page: page + 1, pageSize });
  const rows = list.data?.data ?? [];
  const send = can('messages.send');

  // Arriving from a room: open the composer for it once, then clean the address.
  useEffect(() => {
    if (params.get('compose') !== '1') return;
    const room = params.get('roomId') && params.get('room') ? { id: params.get('roomId')!, number: params.get('room')! } : undefined;
    if (send) setCompose({ hotelId: params.get('hotelId') ?? undefined, room });
    setParams({}, { replace: true });
  }, [params, setParams, send]);

  return (
    <>
      <PageHeader
        title="Guest messages"
        subtitle="Send messages to guests' TVs, by room, floor or the whole hotel, and see who read them."
        actions={send && (
          <>
            {can('messages.emergency') && <Button color="error" startIcon={<CampaignOutlined />} onClick={() => setCompose({ hotelId: hotelId || undefined, kind: 'emergency' })}>Emergency broadcast</Button>}
            <Button variant="contained" startIcon={<SendOutlined />} onClick={() => setCompose({ hotelId: hotelId || undefined })}>New message</Button>
          </>
        )}
      />
      <Tabs value={tab} onChange={(_e, v: MessagesTab) => setParams(v === 'sent' ? {} : { tab: v }, { replace: true })} sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Tab value="sent" label="Messages" />
        <Tab value="templates" label="Templates" />
      </Tabs>
      {tab === 'templates' ? (
        <TemplatesTab onUse={(t) => setCompose({ hotelId: hotelId || undefined, template: t })} />
      ) : (
        <>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 2 }}>
            <TextField select size="small" label="Hotel" value={hotelId} onChange={(e) => { setHotelId(e.target.value); setPage(0); }} sx={{ minWidth: 220 }} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
              <MenuItem value="">All hotels</MenuItem>
              {(hotels.data?.data ?? []).map((h) => <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>)}
            </TextField>
            <TextField select size="small" label="Status" value={status} onChange={(e) => { setStatus(e.target.value as MessageStatus | ''); setPage(0); }} sx={{ minWidth: 180 }} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
              <MenuItem value="">Any status</MenuItem>
              {STATUSES.map((s) => <MenuItem key={s} value={s}>{STATUS_LABELS[s]}</MenuItem>)}
            </TextField>
          </Stack>
          <QueryState isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
            {rows.length === 0 ? (
              <Card><Box sx={{ py: 8, px: 2, textAlign: 'center', color: 'text.secondary' }}>
                {hotelId || status ? 'No messages match these filters.' : 'No messages yet. A message shows on the TVs you choose, in each guest\'s language, until it expires or you withdraw it.'}
              </Box></Card>
            ) : (
              <Card>
                <TableContainer>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>Message</TableCell>
                        <TableCell>To</TableCell>
                        <TableCell>Status</TableCell>
                        <TableCell>When</TableCell>
                        <TableCell>Delivery</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {rows.map((m) => (
                        <TableRow key={m.id} hover onClick={() => setOpenId(m.id)} sx={{ cursor: 'pointer' }}>
                          <TableCell sx={{ maxWidth: 360 }}>
                            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                              {m.kind === 'emergency' && <Chip size="small" color="error" label="Emergency" />}
                              <Typography variant="body2" sx={{ fontWeight: 500 }} noWrap>{m.title}</Typography>
                            </Stack>
                            <Typography variant="caption" color="text.secondary" noWrap component="div">{m.body}</Typography>
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2">{m.audienceLabel}</Typography>
                            <Typography variant="caption" color="text.secondary">{m.hotelName}</Typography>
                          </TableCell>
                          <TableCell><Chip size="small" color={STATUS_COLORS[m.status]} variant={m.status === 'sent' ? 'filled' : 'outlined'} label={STATUS_LABELS[m.status]} /></TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{formatDateTime(m.status === 'scheduled' ? m.sendAt : m.sentAt)}</TableCell>
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>{deliveryText(m.status, m.counts)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
                <TablePagination
                  component="div"
                  count={list.data?.meta.total ?? 0}
                  page={page}
                  rowsPerPage={pageSize}
                  rowsPerPageOptions={[10, 25, 50, 100]}
                  onPageChange={(_e, p) => setPage(p)}
                  onRowsPerPageChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); }}
                />
              </Card>
            )}
          </QueryState>
        </>
      )}
      <ComposeDialog open={!!compose} start={compose ?? {}} onClose={() => setCompose(null)} onSent={(id) => { setParams({}, { replace: true }); setOpenId(id); }} />
      <MessageDrawer id={openId} onClose={() => setOpenId(null)} />
    </>
  );
}
