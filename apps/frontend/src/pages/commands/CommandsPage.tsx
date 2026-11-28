import { useState } from 'react';
import { Alert, Box, Button, Card, MenuItem, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow, TextField, Typography } from '@mui/material';
import SendOutlined from '@mui/icons-material/SendOutlined';
import type { CommandBatch } from '@hle/shared';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useCommandBatches } from '../../hooks/commandQueries';
import { useHotelOptions } from '../../hooks/fleetQueries';
import { useFleetRealtime } from '../../hooks/useFleetRealtime';
import { describeCommand } from '../../utils/commands';
import { formatDateTime, formatRelative } from '../../utils/format';
import { DeviceDetailDrawer } from '../devices/DeviceDetailDrawer';
import { BatchProgress, CommandBatchDrawer } from './CommandBatchDrawer';
import { SendCommandDialog } from './SendCommandDialog';

export function CommandsPage() {
  useFleetRealtime();
  const { can } = useAuth();
  const [hotelId, setHotelId] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [sending, setSending] = useState(false);
  const [batchId, setBatchId] = useState<string | null>(null);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [sent, setSent] = useState<CommandBatch | null>(null);
  const hotels = useHotelOptions();
  const list = useCommandBatches({ page: page + 1, pageSize, hotelId: hotelId || undefined });
  const rows = list.data?.data ?? [];

  return (
    <>
      <PageHeader
        title="Remote commands"
        subtitle="Send commands to TVs and follow each one until every TV has answered. Updates in real time."
        actions={can('devices.command') && <Button variant="contained" startIcon={<SendOutlined />} onClick={() => setSending(true)}>Send command</Button>}
      />
      {sent && (
        <Alert severity="success" onClose={() => setSent(null)} sx={{ mb: 2 }} action={<Button color="inherit" size="small" onClick={() => setBatchId(sent.id)}>Follow it</Button>}>
          {describeCommand(sent.type, sent.payload)} sent to {sent.total} {sent.total === 1 ? 'TV' : 'TVs'}.
        </Alert>
      )}
      <Card>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ p: 2 }}>
          <TextField select label="Hotel" value={hotelId} onChange={(e) => { setHotelId(e.target.value); setPage(0); }} sx={{ minWidth: 220 }} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
            <MenuItem value="">All hotels</MenuItem>
            {hotels.data?.data.map((h) => <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>)}
          </TextField>
        </Stack>
        <QueryState isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Command</TableCell>
                  <TableCell>Sent to</TableCell>
                  <TableCell sx={{ width: 260 }}>Progress</TableCell>
                  <TableCell>Sent</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((b) => (
                  <TableRow key={b.id} hover sx={{ cursor: 'pointer' }} onClick={() => setBatchId(b.id)}>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{describeCommand(b.type, b.payload)}</Typography>
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2">{b.targetLabel}</Typography>
                      <Typography variant="caption" color="text.secondary">{b.total} {b.total === 1 ? 'TV' : 'TVs'}{b.hotelName && !b.targetLabel.startsWith(b.hotelName) ? ` · ${b.hotelName}` : ''}</Typography>
                    </TableCell>
                    <TableCell><BatchProgress batch={b} /></TableCell>
                    <TableCell>
                      <Typography variant="body2" title={formatDateTime(b.createdAt)}>{formatRelative(b.createdAt)}</Typography>
                      <Typography variant="caption" color="text.secondary">{b.createdBy ?? 'Deleted user'}</Typography>
                    </TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4}>
                      <Box sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
                        No commands sent yet. Send one here, from the TV fleet list, or from a TV's details.
                      </Box>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination component="div" count={list.data?.meta.total ?? 0} page={page} rowsPerPage={pageSize} rowsPerPageOptions={[10, 25, 50, 100]} onPageChange={(_e, p) => setPage(p)} onRowsPerPageChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); }} />
        </QueryState>
      </Card>
      <SendCommandDialog open={sending} target={{ hotelId: hotelId || undefined }} onClose={() => setSending(false)} onSent={setSent} />
      <CommandBatchDrawer batchId={batchId} onClose={() => setBatchId(null)} onOpenDevice={setDeviceId} />
      <DeviceDetailDrawer deviceId={deviceId} onClose={() => setDeviceId(null)} onSelect={setDeviceId} />
    </>
  );
}
