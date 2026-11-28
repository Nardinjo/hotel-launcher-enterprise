import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Card,
  Chip,
  FormControlLabel,
  InputAdornment,
  Menu,
  MenuItem,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import FileDownloadOutlined from '@mui/icons-material/FileDownloadOutlined';
import type { AuditLogEntry } from '@hle/shared';
import { auditApi, type AuditFilter, type AuditListParams } from '../../api/audit';
import { errorMessage } from '../../api/client';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { SortableHeader } from '../../components/SortableHeader';
import { useAuth } from '../../context/AuthContext';
import { useAdminSocket } from '../../hooks/useAdminSocket';
import { useDebounce } from '../../hooks/useDebounce';
import { queryKeys, useAuditActions, useAuditList } from '../../hooks/queries';
import { formatDateTime, formatRelative, humanizeAction } from '../../utils/format';
import { AuditDetailDrawer } from './AuditDetailDrawer';

/** Converts a datetime-local input value to an ISO timestamp. */
const toIso = (local: string) => (local ? new Date(local).toISOString() : undefined);

export function AuditLogPage() {
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const { socket, connected } = useAdminSocket();
  const [search, setSearch] = useState('');
  const [action, setAction] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<'' | 'success' | 'failure'>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [sort, setSort] = useState<AuditListParams['sort']>('occurredAt');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');
  const [live, setLive] = useState(true);
  const [newCount, setNewCount] = useState(0);
  const [selected, setSelected] = useState<AuditLogEntry | null>(null);
  const [exportAnchor, setExportAnchor] = useState<HTMLElement | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const debouncedSearch = useDebounce(search);

  const filter: AuditFilter = {
    search: debouncedSearch || undefined,
    action: action ?? undefined,
    outcome: outcome || undefined,
    from: toIso(from),
    to: toIso(to),
  };
  const params: AuditListParams = { ...filter, page: page + 1, pageSize, sort, order };
  const list = useAuditList(params);
  const actions = useAuditActions();

  useEffect(() => {
    if (!connected) return;
    let active = true;
    void socket.emitWithAck('subscribe:audit').catch(() => undefined);
    const onEntry = () => {
      if (!active) return;
      if (live) void queryClient.invalidateQueries({ queryKey: queryKeys.audit });
      else setNewCount((n) => n + 1);
    };
    socket.on('audit:created', onEntry);
    return () => {
      active = false;
      socket.off('audit:created', onEntry);
    };
  }, [socket, connected, live, queryClient]);

  const resetPage = () => setPage(0);
  const onSort = (c: AuditListParams['sort'], o: 'asc' | 'desc') => { setSort(c); setOrder(o); };

  const download = async (format: 'csv' | 'json') => {
    setExportAnchor(null);
    setExportError(null);
    setExporting(true);
    try {
      await auditApi.download(filter, format);
    } catch (err) {
      setExportError(errorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Audit log"
        subtitle="Every sign-in and administrative change, with who did it and from where."
        actions={
          <>
            <FormControlLabel control={<Switch checked={live} onChange={(e) => { setLive(e.target.checked); setNewCount(0); }} />} label="Live" />
            {can('audit.export') && (
              <>
                <Button variant="outlined" startIcon={<FileDownloadOutlined />} onClick={(e) => setExportAnchor(e.currentTarget)} loading={exporting}>Export</Button>
                <Menu anchorEl={exportAnchor} open={Boolean(exportAnchor)} onClose={() => setExportAnchor(null)}>
                  <MenuItem onClick={() => void download('csv')}>CSV (spreadsheet)</MenuItem>
                  <MenuItem onClick={() => void download('json')}>JSON</MenuItem>
                </Menu>
              </>
            )}
          </>
        }
      />
      {exportError && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setExportError(null)}>{exportError}</Alert>}
      <Card>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} useFlexGap sx={{ p: 2, flexWrap: 'wrap' }}>
          <TextField
            placeholder="Search action, actor, entity or IP"
            value={search}
            onChange={(e) => { setSearch(e.target.value); resetPage(); }}
            sx={{ flex: '1 1 280px' }}
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }, htmlInput: { 'aria-label': 'Search audit log' } }}
          />
          <Autocomplete
            options={actions.data ?? []}
            value={action}
            onChange={(_e, v) => { setAction(v); resetPage(); }}
            getOptionLabel={humanizeAction}
            sx={{ minWidth: 220 }}
            size="small"
            renderInput={(p) => <TextField {...p} label="Action" />}
          />
          <TextField select label="Outcome" value={outcome} onChange={(e) => { setOutcome(e.target.value as typeof outcome); resetPage(); }} sx={{ minWidth: 140 }}>
            <MenuItem value="">Any</MenuItem>
            <MenuItem value="success">Success</MenuItem>
            <MenuItem value="failure">Failure</MenuItem>
          </TextField>
          <TextField type="datetime-local" label="From" value={from} onChange={(e) => { setFrom(e.target.value); resetPage(); }} slotProps={{ inputLabel: { shrink: true } }} />
          <TextField type="datetime-local" label="To" value={to} onChange={(e) => { setTo(e.target.value); resetPage(); }} slotProps={{ inputLabel: { shrink: true } }} />
        </Stack>
        {!live && newCount > 0 && (
          <Alert
            severity="info"
            sx={{ mx: 2, mb: 2 }}
            action={<Button color="inherit" size="small" onClick={() => { setNewCount(0); void list.refetch(); }}>Show</Button>}
          >
            {newCount} new {newCount === 1 ? 'entry' : 'entries'}
          </Alert>
        )}
        <QueryState isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <SortableHeader label="When" column="occurredAt" sort={sort} order={order} onSort={onSort} />
                  <SortableHeader label="Action" column="action" sort={sort} order={order} onSort={onSort} />
                  <SortableHeader label="Actor" column="actorEmail" sort={sort} order={order} onSort={onSort} />
                  <TableCell>Entity</TableCell>
                  <TableCell>IP address</TableCell>
                  <SortableHeader label="Outcome" column="outcome" sort={sort} order={order} onSort={onSort} />
                </TableRow>
              </TableHead>
              <TableBody>
                {list.data?.data.map((e) => (
                  <TableRow key={e.id} hover onClick={() => setSelected(e)} sx={{ cursor: 'pointer' }}>
                    <TableCell title={formatDateTime(e.occurredAt)} sx={{ whiteSpace: 'nowrap' }}>{formatRelative(e.occurredAt)}</TableCell>
                    <TableCell>{humanizeAction(e.action)}</TableCell>
                    <TableCell>{e.actorEmail ?? <Typography variant="caption" color="text.secondary">system</Typography>}</TableCell>
                    <TableCell>
                      {e.entityType ? (
                        <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: 12 }}>{e.entityType}:{e.entityId?.slice(0, 8)}</Typography>
                      ) : '—'}
                    </TableCell>
                    <TableCell sx={{ fontFamily: 'monospace', fontSize: 12 }}>{e.ipAddress ?? '—'}</TableCell>
                    <TableCell>
                      <Chip size="small" variant="outlined" color={e.outcome === 'success' ? 'success' : 'error'} label={e.outcome} />
                    </TableCell>
                  </TableRow>
                ))}
                {list.data && list.data.data.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6}>
                      <Box sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>No audit entries match these filters.</Box>
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            component="div"
            count={list.data?.meta.total ?? 0}
            page={page}
            rowsPerPage={pageSize}
            rowsPerPageOptions={[25, 50, 100, 200]}
            onPageChange={(_e, p) => setPage(p)}
            onRowsPerPageChange={(e) => { setPageSize(Number(e.target.value)); resetPage(); }}
          />
        </QueryState>
      </Card>
      <AuditDetailDrawer entry={selected} onClose={() => setSelected(null)} />
    </>
  );
}
