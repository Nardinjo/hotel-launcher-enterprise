import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Card, FormControlLabel, Stack, Switch, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow, Typography } from '@mui/material';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { useAssistSessions } from '../../hooks/assistQueries';
import { formatBytes, formatDateTime, formatRelative } from '../../utils/format';
import { sessionDuration } from '../../utils/assist';
import { AssistStatusChip } from './AssistStatusChip';

export function AssistSessionsPage() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const list = useAssistSessions({ page: page + 1, pageSize, open: open || undefined });
  const rows = list.data?.data ?? [];

  return (
    <>
      <PageHeader
        title="Remote assistance"
        subtitle="See a TV's screen and use its remote to help a guest. Start a session from a TV's details in the TV fleet. Checked-in guests are asked first."
      />
      <Card>
        <Stack direction="row" sx={{ p: 2 }}>
          <FormControlLabel control={<Switch checked={open} onChange={(e) => { setOpen(e.target.checked); setPage(0); }} />} label="Only sessions in progress" />
        </Stack>
        <QueryState isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>TV</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Started</TableCell>
                  <TableCell align="right">Duration</TableCell>
                  <TableCell align="right">Keys</TableCell>
                  <TableCell>Logs</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((s) => (
                  <TableRow key={s.id} hover sx={{ cursor: 'pointer' }} onClick={() => navigate(`/assist/${s.id}`)}>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{s.deviceName}</Typography>
                      <Typography variant="caption" color="text.secondary">{[s.hotelName, s.roomNumber ? `Room ${s.roomNumber}` : null].filter(Boolean).join(' · ') || 'Unassigned'}</Typography>
                    </TableCell>
                    <TableCell><AssistStatusChip session={s} /></TableCell>
                    <TableCell>
                      <Typography variant="body2" title={formatDateTime(s.startedAt)}>{formatRelative(s.startedAt)}</Typography>
                      <Typography variant="caption" color="text.secondary">{s.startedBy ?? 'Deleted user'}</Typography>
                    </TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{sessionDuration(s)}</TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{s.keyCount}</TableCell>
                    <TableCell>{s.logsBytes ? formatBytes(s.logsBytes) : '—'}</TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6}>
                      <Box sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
                        {open ? 'No sessions in progress.' : 'No assistance sessions yet. Open a TV in the TV fleet and choose Remote assistance.'}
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
    </>
  );
}
