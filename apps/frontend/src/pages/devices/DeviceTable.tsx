import { useState } from 'react';
import {
  Box,
  Card,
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
import type { DeviceListParams } from '../../api/fleet';
import { QueryState } from '../../components/QueryState';
import { SortableHeader } from '../../components/SortableHeader';
import { DeviceStatusChip } from '../../components/fleet/DeviceStatusChip';
import { useDebounce } from '../../hooks/useDebounce';
import { useDeviceList, useHotelOptions } from '../../hooks/fleetQueries';
import { formatRelative } from '../../utils/format';
import { DeviceDetailDrawer } from './DeviceDetailDrawer';

type StatusFilter = '' | 'online' | 'warning' | 'offline' | 'unassigned';

/** TV list with filters and a detail drawer. Pass `hotelId` to lock it to one hotel. */
export function DeviceTable({ hotelId, initialStatus = '' }: { hotelId?: string; initialStatus?: StatusFilter }) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>(initialStatus);
  const [hotelFilter, setHotelFilter] = useState('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = useState<DeviceListParams['sort']>('name');
  const [order, setOrder] = useState<'asc' | 'desc'>('asc');
  const [selected, setSelected] = useState<string | null>(null);
  const debounced = useDebounce(search);
  const hotels = useHotelOptions(!hotelId);
  const list = useDeviceList({
    page: page + 1,
    pageSize,
    sort,
    order,
    search: debounced || undefined,
    status: status && status !== 'unassigned' ? status : undefined,
    unassigned: status === 'unassigned' ? 'true' : undefined,
    hotelId: hotelId ?? (hotelFilter || undefined),
  });
  const onSort = (c: DeviceListParams['sort'], o: 'asc' | 'desc') => { setSort(c); setOrder(o); };
  const filtered = !!(search || status || hotelFilter);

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
      <QueryState isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
        <TableContainer>
          <Table>
            <TableHead>
              <TableRow>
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
              {list.data?.data.map((d) => (
                <TableRow key={d.id} hover sx={{ cursor: 'pointer' }} onClick={() => setSelected(d.id)}>
                  <TableCell>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{d.name}</Typography>
                    <Typography variant="caption" color="text.secondary">{d.ipAddress || d.serial || d.hardwareId}</Typography>
                  </TableCell>
                  <TableCell><DeviceStatusChip status={d.status} /></TableCell>
                  {!hotelId && <TableCell>{d.hotelName ?? '—'}</TableCell>}
                  <TableCell>{d.roomNumber ?? <Typography variant="body2" color="text.secondary" component="span">Not assigned</Typography>}</TableCell>
                  <TableCell>{[d.manufacturer, d.model].filter(Boolean).join(' ') || '—'}</TableCell>
                  <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{d.launcherVersion || '—'}</TableCell>
                  <TableCell>{d.lastSeenAt ? formatRelative(d.lastSeenAt) : 'Never'}</TableCell>
                </TableRow>
              ))}
              {list.data?.data.length === 0 && (
                <TableRow>
                  <TableCell colSpan={hotelId ? 6 : 7}>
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
      <DeviceDetailDrawer deviceId={selected} onClose={() => setSelected(null)} />
    </Card>
  );
}
