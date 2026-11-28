import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  Checkbox,
  Chip,
  InputAdornment,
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
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import FileDownloadOutlined from '@mui/icons-material/FileDownloadOutlined';
import SendOutlined from '@mui/icons-material/SendOutlined';
import { errorMessage } from '../../api/client';
import { devicesApi, type DeviceFilterParams, type DeviceListParams } from '../../api/fleet';
import { useAuth } from '../../context/AuthContext';
import { QueryState } from '../../components/QueryState';
import { SortableHeader } from '../../components/SortableHeader';
import { DeviceStatusChip } from '../../components/fleet/DeviceStatusChip';
import { useDebounce } from '../../hooks/useDebounce';
import { useDeviceFacets, useDeviceList, useDeviceMutations, useHotelOptions } from '../../hooks/fleetQueries';
import { formatRelative } from '../../utils/format';
import { describeCommand } from '../../utils/commands';
import { SendCommandDialog } from '../commands/SendCommandDialog';
import { DeviceDetailDrawer } from './DeviceDetailDrawer';
import { TagInput, isValidTag } from './TagInput';

type StatusFilter = '' | 'online' | 'warning' | 'offline' | 'unassigned';

interface BulkBarProps {
  selected: string[];
  tagOptions: string[];
  canTag: boolean;
  onDone: (summary: string) => void;
  onSendCommand?: () => void;
}

function BulkActionsBar({ selected, tagOptions, canTag, onDone, onSendCommand }: BulkBarProps) {
  const { bulkTags } = useDeviceMutations();
  const [tags, setTags] = useState<string[]>([]);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (mode: 'add' | 'remove') => {
    setMessage(null);
    try {
      const r = await bulkTags.mutateAsync({ deviceIds: selected, [mode]: tags });
      onDone(`${mode === 'add' ? 'Added' : 'Removed'} ${tags.join(', ')} ${mode === 'add' ? 'to' : 'from'} ${r.updated} ${r.updated === 1 ? 'TV' : 'TVs'}.`);
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
    }
  };
  const ready = tags.length > 0 && tags.every(isValidTag);
  return (
    <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ px: 2, py: 1.5, alignItems: { md: 'center' }, bgcolor: 'action.selected' }} role="region" aria-label="Bulk actions">
      <Typography variant="body2" sx={{ fontWeight: 600, flexShrink: 0 }}>{selected.length} selected</Typography>
      {canTag ? (
        <>
          <Box sx={{ flex: 1, minWidth: 220 }}>
            <TagInput value={tags} onChange={setTags} options={tagOptions} label="Tags to add or remove" helperText="" />
          </Box>
          <Button variant="contained" size="small" disabled={!ready} loading={bulkTags.isPending} onClick={() => void run('add')}>Add tags</Button>
          <Button variant="outlined" size="small" disabled={!ready} loading={bulkTags.isPending} onClick={() => void run('remove')}>Remove tags</Button>
        </>
      ) : <Box sx={{ flex: 1 }} />}
      {onSendCommand && <Button variant="outlined" size="small" startIcon={<SendOutlined />} onClick={onSendCommand} sx={{ flexShrink: 0 }}>Send command</Button>}
      {message && <Typography variant="body2" sx={{ color: message.ok ? 'text.secondary' : 'error.main' }}>{message.text}</Typography>}
    </Stack>
  );
}

const facetLabel = (value: string, count: number, empty: string) => `${value || empty} (${count})`;

/** TV list with filters and a detail drawer. Pass `hotelId` to lock it to one hotel. */
export function DeviceTable({ hotelId, initialStatus = '' }: { hotelId?: string; initialStatus?: StatusFilter }) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>(initialStatus);
  const [hotelFilter, setHotelFilter] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = useState<DeviceListParams['sort']>('name');
  const [order, setOrder] = useState<'asc' | 'desc'>('asc');
  const [tag, setTag] = useState('');
  const [model, setModel] = useState('');
  const [launcherVersion, setLauncherVersion] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [checked, setChecked] = useState<string[]>([]);
  const [exportError, setExportError] = useState<string | null>(null);
  const [bulkResult, setBulkResult] = useState<string | null>(null);
  const { can } = useAuth();
  const canTag = can('devices.update');
  const canCommand = can('devices.command');
  const canSelect = canTag || canCommand;
  const [sendingTo, setSendingTo] = useState<string[] | null>(null);
  const debounced = useDebounce(search);
  const hotels = useHotelOptions(!hotelId);
  const scopeHotel = hotelId ?? (hotelFilter || undefined);
  const facets = useDeviceFacets(scopeHotel);
  // A model is matched exactly, so "" means "any" and the model facet's empty value isn't offered.
  const filters: DeviceFilterParams = {
    search: debounced || undefined,
    status: status && status !== 'unassigned' ? status : undefined,
    unassigned: status === 'unassigned' ? 'true' : undefined,
    hotelId: scopeHotel,
    tag: tag || undefined,
    model: model || undefined,
    launcherVersion: launcherVersion || undefined,
  };
  const list = useDeviceList({ page: page + 1, pageSize, sort, order, ...filters });
  const onSort = (c: DeviceListParams['sort'], o: 'asc' | 'desc') => { setSort(c); setOrder(o); };
  const filtered = !!(search || status || hotelFilter || tag || model || launcherVersion);
  const rows = list.data?.data ?? [];
  const pageIds = rows.map((d) => d.id);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => checked.includes(id));
  const toggle = (id: string) => setChecked((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const toggleAll = () => setChecked((s) => (allOnPage ? s.filter((id) => !pageIds.includes(id)) : [...new Set([...s, ...pageIds])]));
  const resetPage = () => setPage(0);

  const exportCsv = async () => {
    setExportError(null);
    try {
      const blob = await devicesApi.exportCsv(filters);
      const href = URL.createObjectURL(blob);
      Object.assign(document.createElement('a'), { href, download: `tvs-${new Date().toISOString().slice(0, 10)}.csv` }).click();
      URL.revokeObjectURL(href);
    } catch (err) {
      setExportError(errorMessage(err));
    }
  };

  return (
    <Card>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ p: 2 }}>
        <TextField
          placeholder="Search by name, room, model, serial, MAC or IP"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(0); }}
          sx={{ flex: 1 }}
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }, htmlInput: { 'aria-label': 'Search TVs' } }}
        />
        {!hotelId && (
          <TextField select label="Hotel" value={hotelFilter} onChange={(e) => { setHotelFilter(e.target.value); setPage(0); }} sx={{ minWidth: 200 }}>
            <MenuItem value="">All hotels</MenuItem>
            {hotels.data?.data.map((h) => <MenuItem key={h.id} value={h.id}>{h.name}</MenuItem>)}
          </TextField>
        )}
        <TextField select label="Status" value={status} onChange={(e) => { setStatus(e.target.value as StatusFilter); setPage(0); }} sx={{ minWidth: 160 }}>
          <MenuItem value="">All</MenuItem>
          <MenuItem value="online">Online</MenuItem>
          <MenuItem value="warning">Warning</MenuItem>
          <MenuItem value="offline">Offline</MenuItem>
          <MenuItem value="unassigned">No room</MenuItem>
        </TextField>
      </Stack>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ px: 2, pb: 2 }}>
        <TextField select label="Tag" value={tag} onChange={(e) => { setTag(e.target.value); resetPage(); }} sx={{ minWidth: 160 }}>
          <MenuItem value="">Any tag</MenuItem>
          {facets.data?.tags.map((f) => <MenuItem key={f.value} value={f.value}>{facetLabel(f.value, f.count, '')}</MenuItem>)}
          {tag && !facets.data?.tags.some((f) => f.value === tag) && <MenuItem value={tag}>{tag}</MenuItem>}
        </TextField>
        <TextField select label="Model" value={model} onChange={(e) => { setModel(e.target.value); resetPage(); }} sx={{ minWidth: 200 }}>
          <MenuItem value="">Any model</MenuItem>
          {facets.data?.models.filter((f) => f.value).map((f) => <MenuItem key={f.value} value={f.value}>{facetLabel(f.value, f.count, '')}</MenuItem>)}
        </TextField>
        <TextField select label="Launcher version" value={launcherVersion} onChange={(e) => { setLauncherVersion(e.target.value); resetPage(); }} sx={{ minWidth: 180 }}>
          <MenuItem value="">Any version</MenuItem>
          {facets.data?.launcherVersions.filter((f) => f.value).map((f) => <MenuItem key={f.value} value={f.value}>{facetLabel(f.value, f.count, '')}</MenuItem>)}
        </TextField>
        <Box sx={{ flex: 1 }} />
        <Button variant="outlined" startIcon={<FileDownloadOutlined />} onClick={() => void exportCsv()} sx={{ flexShrink: 0, alignSelf: { md: 'center' } }}>Export CSV</Button>
      </Stack>
      {exportError && <Alert severity="error" sx={{ mx: 2, mb: 2 }}>{exportError}</Alert>}
      {canSelect && checked.length > 0 && (
        <BulkActionsBar
          selected={checked}
          canTag={canTag}
          tagOptions={facets.data?.tags.map((t) => t.value) ?? []}
          onDone={(summary) => { setChecked([]); setBulkResult(summary); }}
          onSendCommand={canCommand ? () => setSendingTo(checked) : undefined}
        />
      )}
      {bulkResult && checked.length === 0 && <Alert severity="success" onClose={() => setBulkResult(null)} sx={{ mx: 2, mb: 2 }}>{bulkResult}</Alert>}
      <QueryState isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
        <TableContainer>
          <Table>
            <TableHead>
              <TableRow>
                {canSelect && (
                  <TableCell padding="checkbox">
                    <Checkbox size="small" checked={allOnPage} indeterminate={!allOnPage && pageIds.some((id) => checked.includes(id))} onChange={toggleAll} slotProps={{ input: { 'aria-label': 'Select all TVs on this page' } }} />
                  </TableCell>
                )}
                <SortableHeader label="TV" column="name" sort={sort} order={order} onSort={onSort} />
                <SortableHeader label="Status" column="status" sort={sort} order={order} onSort={onSort} />
                {!hotelId && <SortableHeader label="Hotel" column="hotel" sort={sort} order={order} onSort={onSort} />}
                <SortableHeader label="Room" column="room" sort={sort} order={order} onSort={onSort} />
                <SortableHeader label="Model" column="model" sort={sort} order={order} onSort={onSort} />
                <SortableHeader label="Launcher" column="launcherVersion" sort={sort} order={order} onSort={onSort} />
                <SortableHeader label="Last seen" column="lastSeenAt" sort={sort} order={order} onSort={onSort} />
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((d) => (
                <TableRow key={d.id} hover selected={checked.includes(d.id)} sx={{ cursor: 'pointer' }} onClick={() => setSelected(d.id)}>
                  {canSelect && (
                    <TableCell padding="checkbox" onClick={(e) => e.stopPropagation()}>
                      <Checkbox size="small" checked={checked.includes(d.id)} onChange={() => toggle(d.id)} slotProps={{ input: { 'aria-label': `Select ${d.name}` } }} />
                    </TableCell>
                  )}
                  <TableCell>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{d.name}</Typography>
                    <Typography variant="caption" color="text.secondary">{d.ipAddress || d.serial || d.hardwareId}</Typography>
                    {d.tags.length > 0 && (
                      <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: 'wrap', mt: 0.5 }}>
                        {d.tags.map((t) => <Chip key={t} size="small" variant="outlined" label={t} sx={{ height: 20, fontSize: 11 }} />)}
                      </Stack>
                    )}
                  </TableCell>
                  <TableCell><DeviceStatusChip status={d.status} /></TableCell>
                  {!hotelId && <TableCell>{d.hotelName ?? '—'}</TableCell>}
                  <TableCell>{d.roomNumber ?? <Typography variant="body2" color="text.secondary" component="span">Not assigned</Typography>}</TableCell>
                  <TableCell>{[d.manufacturer, d.model].filter(Boolean).join(' ') || '—'}</TableCell>
                  <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{d.launcherVersion || '—'}</TableCell>
                  <TableCell>{d.lastSeenAt ? formatRelative(d.lastSeenAt) : 'Never'}</TableCell>
                </TableRow>
              ))}
              {rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={(hotelId ? 6 : 7) + (canSelect ? 1 : 0)}>
                    <Box sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
                      {filtered ? 'No TVs match these filters.' : 'No TVs enrolled yet. Create an enrollment code on a hotel, then enter it on the TV.'}
                    </Box>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
        <TablePagination component="div" count={list.data?.meta.total ?? 0} page={page} rowsPerPage={pageSize} rowsPerPageOptions={[10, 25, 50, 100]} onPageChange={(_e, p) => setPage(p)} onRowsPerPageChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); }} />
      </QueryState>
      <DeviceDetailDrawer deviceId={selected} onClose={() => setSelected(null)} onSelect={setSelected} />
      <SendCommandDialog
        open={!!sendingTo}
        target={{ deviceIds: sendingTo ?? [], label: `${sendingTo?.length ?? 0} selected ${sendingTo?.length === 1 ? 'TV' : 'TVs'}` }}
        onClose={() => setSendingTo(null)}
        onSent={(b) => { setChecked([]); setBulkResult(`${describeCommand(b.type, b.payload)} sent to ${b.total} ${b.total === 1 ? 'TV' : 'TVs'}. Follow it under Remote commands.`); }}
      />
    </Card>
  );
}
