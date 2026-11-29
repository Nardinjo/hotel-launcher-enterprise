import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { JOB_TYPE_LABELS, type JobQueueSummary, type JobStatus } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useBackgroundJobs, useJobTypes, useRetryJob } from '../../hooks/adminQueries';
import { formatDateTime, formatRelative } from '../../utils/format';

const STATUS: Record<JobStatus, { label: string; color: 'default' | 'info' | 'success' | 'error' }> = {
  queued: { label: 'Waiting', color: 'default' },
  running: { label: 'Running', color: 'info' },
  succeeded: { label: 'Done', color: 'success' },
  failed: { label: 'Failed', color: 'error' },
};

/** Longer than this behind, and the queue is not keeping up. */
const BEHIND_SECONDS = 60;

function waitText(seconds: number | null): string {
  if (seconds === null) return 'Nothing waiting';
  if (seconds < 60) return `Up to date (${seconds} s)`;
  return `${Math.round(seconds / 60)} min behind`;
}

/** Work the server does in the background: notifications, clean-ups, the daily backup. */
export function BackgroundJobsCard({ summary }: { summary: JobQueueSummary }) {
  const { can } = useAuth();
  const [status, setStatus] = useState<JobStatus | 'all'>(summary.failed > 0 ? 'failed' : 'all');
  const [type, setType] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const jobs = useBackgroundJobs({ status: status === 'all' ? undefined : status, type: type || undefined, page: page + 1, pageSize });
  const types = useJobTypes();
  const retry = useRetryJob();
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const runAgain = async (id: string, label: string) => {
    setMessage(null);
    try {
      await retry.mutateAsync(id);
      setMessage({ ok: true, text: `${label}: queued to run again.` });
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
    }
  };

  return (
    <Card>
      <CardContent>
        <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Background jobs</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Alert notifications, hourly clean-ups and the daily backup run here, retry on their own, and wait in the database if the server restarts.
        </Typography>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', mb: 2 }} aria-label="Job counts">
          <Chip label={`${summary.queued} waiting`} />
          <Chip label={`${summary.running} running`} color={summary.running ? 'info' : 'default'} />
          <Chip label={`${summary.failed} failed`} color={summary.failed ? 'error' : 'default'} />
          <Chip label={`${summary.succeededLastDay.toLocaleString()} done in 24 h`} color="success" variant="outlined" />
          <Chip label={waitText(summary.oldestWaitingSeconds)} color={(summary.oldestWaitingSeconds ?? 0) > BEHIND_SECONDS ? 'warning' : 'default'} variant="outlined" />
        </Stack>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 1, alignItems: { sm: 'center' } }}>
          <ToggleButtonGroup
            size="small"
            exclusive
            value={status}
            onChange={(_e, v: JobStatus | 'all' | null) => {
              if (v) {
                setStatus(v);
                setPage(0);
              }
            }}
            aria-label="Show jobs"
          >
            <ToggleButton value="all">All</ToggleButton>
            <ToggleButton value="failed">Failed</ToggleButton>
            <ToggleButton value="queued">Waiting</ToggleButton>
            <ToggleButton value="running">Running</ToggleButton>
          </ToggleButtonGroup>
          <TextField
            select
            size="small"
            label="Kind"
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setPage(0);
            }}
            sx={{ minWidth: 240 }}
          >
            <MenuItem value="">All kinds</MenuItem>
            {(types.data ?? []).map((t) => (
              <MenuItem key={t} value={t}>{JOB_TYPE_LABELS[t] ?? t}</MenuItem>
            ))}
          </TextField>
        </Stack>
        {message && <Alert severity={message.ok ? 'success' : 'error'} onClose={() => setMessage(null)} sx={{ my: 1 }}>{message.text}</Alert>}
        <QueryState isLoading={jobs.isLoading} error={jobs.error} onRetry={() => void jobs.refetch()}>
          {jobs.data && jobs.data.data.length === 0 ? (
            <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
              {status === 'failed' ? 'No failed jobs.' : 'No jobs here.'}
            </Typography>
          ) : (
            <TableContainer>
              <Table size="small" aria-label="Background jobs">
                <TableHead>
                  <TableRow>
                    <TableCell>Job</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell>Tries</TableCell>
                    <TableCell>When</TableCell>
                    <TableCell>Last error</TableCell>
                    {can('settings.manage') && <TableCell padding="checkbox" />}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {(jobs.data?.data ?? []).map((j) => (
                    <TableRow key={j.id}>
                      <TableCell>
                        <Typography variant="body2">{j.label}</Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>{j.type}</Typography>
                      </TableCell>
                      <TableCell><Chip size="small" label={STATUS[j.status].label} color={STATUS[j.status].color} /></TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{j.attempts} of {j.maxAttempts}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }} title={formatDateTime(j.finishedAt ?? j.runAt)}>
                        {j.status === 'queued' ? `${Date.parse(j.runAt) > Date.now() ? 'Runs' : 'Due'} ${formatRelative(j.runAt)}` : formatRelative(j.finishedAt ?? j.runAt)}
                      </TableCell>
                      <TableCell sx={{ maxWidth: 360 }}>
                        <Typography variant="body2" color={j.lastError ? 'error' : 'text.secondary'} sx={{ wordBreak: 'break-word' }}>{j.lastError ?? '—'}</Typography>
                      </TableCell>
                      {can('settings.manage') && (
                        <TableCell padding="checkbox" sx={{ pr: 1 }}>
                          {j.status === 'failed' && (
                            <Box sx={{ whiteSpace: 'nowrap' }}>
                              <Button size="small" loading={retry.isPending && retry.variables === j.id} onClick={() => void runAgain(j.id, j.label)}>Run again</Button>
                            </Box>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
          <TablePagination
            component="div"
            count={jobs.data?.meta.total ?? 0}
            page={page}
            rowsPerPage={pageSize}
            rowsPerPageOptions={[10, 25, 50]}
            onPageChange={(_e, p) => setPage(p)}
            onRowsPerPageChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(0);
            }}
          />
        </QueryState>
      </CardContent>
    </Card>
  );
}
