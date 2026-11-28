import { useState } from 'react';
import {
  Box,
  Button,
  Card,
  Checkbox,
  Chip,
  IconButton,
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
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import GridViewOutlined from '@mui/icons-material/GridViewOutlined';
import ViewListOutlined from '@mui/icons-material/ViewListOutlined';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import FileDownloadOutlined from '@mui/icons-material/FileDownloadOutlined';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import SearchIcon from '@mui/icons-material/Search';
import type { Hotel, Room } from '@hle/shared';
import { ROOM_STATUSES } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { roomsApi, type RoomListParams } from '../../api/fleet';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { SortableHeader } from '../../components/SortableHeader';
import { useAuth } from '../../context/AuthContext';
import { useRoomList, useRoomMutations } from '../../hooks/fleetQueries';
import { useDebounce } from '../../hooks/useDebounce';
import { ROOM_STATUS_LABEL, RoomFormDialog } from './RoomFormDialog';
import { RoomDrawer } from './RoomDrawer';
import { RoomFloorMap } from './RoomFloorMap';
import { RoomImportDialog } from './RoomImportDialog';

type View = 'map' | 'list';
const MAP_PAGE_SIZE = 200;

function BulkStatusBar({ hotelId, selected, onDone }: { hotelId: string; selected: string[]; onDone: () => void }) {
  const { bulkStatus } = useRoomMutations(hotelId);
  const [status, setStatus] = useState<Room['status']>('maintenance');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const apply = async () => {
    setMessage(null);
    try {
      const r = await bulkStatus.mutateAsync({ roomIds: selected, status });
      setMessage({ ok: true, text: r.updated ? `${r.updated} ${r.updated === 1 ? 'room' : 'rooms'} set to ${ROOM_STATUS_LABEL[status].toLowerCase()}.` : 'Those rooms already had that status.' });
      onDone();
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
    }
  };
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ px: 2, py: 1.25, alignItems: { sm: 'center' }, bgcolor: 'action.selected' }} role="region" aria-label="Bulk actions">
      <Typography variant="body2" sx={{ fontWeight: 600 }}>{selected.length} selected</Typography>
      <TextField select size="small" label="Set status to" value={status} onChange={(e) => setStatus(e.target.value as Room['status'])} sx={{ minWidth: 170 }}>
        {ROOM_STATUSES.map((s) => <MenuItem key={s} value={s}>{ROOM_STATUS_LABEL[s]}</MenuItem>)}
      </TextField>
      <Button variant="contained" size="small" loading={bulkStatus.isPending} onClick={() => void apply()}>Apply</Button>
      {message && <Typography variant="body2" sx={{ color: message.ok ? 'text.secondary' : 'error.main' }}>{message.text}</Typography>}
    </Stack>
  );
}

export function RoomsTab({ hotel }: { hotel: Hotel }) {
  const hotelId = hotel.id;
  const hotelCode = hotel.code;
  const { can } = useAuth();
  const [view, setView] = useState<View>('map');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'' | Room['status']>('');
  const [occupied, setOccupied] = useState<'' | 'true' | 'false'>('');
  const [page, setPage] = useState(0);
  const [listPageSize, setListPageSize] = useState(50);
  const pageSize = view === 'map' ? MAP_PAGE_SIZE : listPageSize;
  const [selected, setSelected] = useState<string[]>([]);
  const [openRoomId, setOpenRoomId] = useState<string | null>(null);
  const [sort, setSort] = useState<RoomListParams['sort']>('number');
  const [order, setOrder] = useState<'asc' | 'desc'>('asc');
  const [editing, setEditing] = useState<Room | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Room | null>(null);
  const [importing, setImporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const exportRooms = async () => {
    setExportError(null);
    try {
      const blob = await roomsApi.exportCsv(hotelId);
      const href = URL.createObjectURL(blob);
      Object.assign(document.createElement('a'), { href, download: `rooms-${hotelCode ?? hotelId.slice(0, 8)}.csv` }).click();
      URL.revokeObjectURL(href);
    } catch (err) {
      setExportError(errorMessage(err));
    }
  };
  const debounced = useDebounce(search);
  const list = useRoomList(hotelId, {
    page: page + 1,
    pageSize,
    sort: view === 'map' ? 'number' : sort,
    order: view === 'map' ? 'asc' : order,
    search: debounced || undefined,
    status: status || undefined,
    occupied: occupied || undefined,
  });
  const rows = list.data?.data ?? [];
  const pageIds = rows.map((r) => r.id);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.includes(id));
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const toggleAll = () => setSelected((s) => (allOnPage ? s.filter((id) => !pageIds.includes(id)) : [...new Set([...s, ...pageIds])]));
  const { remove } = useRoomMutations(hotelId);
  const onSort = (c: RoomListParams['sort'], o: 'asc' | 'desc') => { setSort(c); setOrder(o); };
  const canEdit = can('rooms.update');
  const canDelete = can('rooms.delete');
  const filtered = !!(search || status || occupied);
  const changeView = (v: View | null) => { if (v) { setView(v); setPage(0); setSelected([]); } };

  return (
    <Card>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ p: 2 }}>
        <TextField
          placeholder="Search rooms"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(0); }}
          sx={{ flex: 1 }}
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }, htmlInput: { 'aria-label': 'Search rooms' } }}
        />
        <TextField select label="Status" value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPage(0); }} sx={{ minWidth: 150 }}>
          <MenuItem value="">All</MenuItem>
          {ROOM_STATUSES.map((s) => <MenuItem key={s} value={s}>{ROOM_STATUS_LABEL[s]}</MenuItem>)}
        </TextField>
        <TextField select label="Occupancy" value={occupied} onChange={(e) => { setOccupied(e.target.value as typeof occupied); setPage(0); }} sx={{ minWidth: 140 }}>
          <MenuItem value="">All</MenuItem>
          <MenuItem value="true">Occupied</MenuItem>
          <MenuItem value="false">Vacant</MenuItem>
        </TextField>
        <ToggleButtonGroup exclusive size="small" value={view} onChange={(_e, v: View | null) => changeView(v)} aria-label="Room view" sx={{ flexShrink: 0 }}>
          <ToggleButton value="map" aria-label="Floor map"><Tooltip title="Floor map"><GridViewOutlined fontSize="small" /></Tooltip></ToggleButton>
          <ToggleButton value="list" aria-label="List"><Tooltip title="List"><ViewListOutlined fontSize="small" /></Tooltip></ToggleButton>
        </ToggleButtonGroup>
        <Button variant="outlined" startIcon={<FileDownloadOutlined />} onClick={() => void exportRooms()} sx={{ flexShrink: 0 }}>Export</Button>
        {can('rooms.create') && can('rooms.update') && (
          <Button variant="outlined" startIcon={<UploadFileOutlined />} onClick={() => setImporting(true)} sx={{ flexShrink: 0 }}>Import</Button>
        )}
        {can('rooms.create') && <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)} sx={{ flexShrink: 0 }}>Add room</Button>}
      </Stack>
      {exportError && <Box sx={{ px: 2, pb: 1, color: 'error.main' }}><Typography variant="body2">{exportError}</Typography></Box>}
      {view === 'list' && canEdit && selected.length > 0 && <BulkStatusBar hotelId={hotelId} selected={selected} onDone={() => setSelected([])} />}
      <QueryState isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
        {rows.length === 0 && (
          <Box sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>{filtered ? 'No rooms match these filters.' : 'No rooms yet.'}</Box>
        )}
        {view === 'map' && rows.length > 0 && <RoomFloorMap rooms={rows} onOpen={(r) => setOpenRoomId(r.id)} />}
        {view === 'list' && rows.length > 0 && (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  {canEdit && (
                    <TableCell padding="checkbox">
                      <Checkbox size="small" checked={allOnPage} indeterminate={!allOnPage && pageIds.some((id) => selected.includes(id))} onChange={toggleAll} slotProps={{ input: { 'aria-label': 'Select all rooms on this page' } }} />
                    </TableCell>
                  )}
                  <SortableHeader label="Room" column="number" sort={sort} order={order} onSort={onSort} />
                  <SortableHeader label="Floor" column="floor" sort={sort} order={order} onSort={onSort} />
                  <SortableHeader label="Type" column="roomType" sort={sort} order={order} onSort={onSort} />
                  <SortableHeader label="Status" column="status" sort={sort} order={order} onSort={onSort} />
                  <TableCell>Guest</TableCell>
                  <TableCell align="right">TVs online</TableCell>
                  {(canEdit || canDelete) && <TableCell align="right" />}
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id} hover selected={selected.includes(r.id)} onClick={() => setOpenRoomId(r.id)} sx={{ cursor: 'pointer' }}>
                    {canEdit && (
                      <TableCell padding="checkbox" onClick={(e) => e.stopPropagation()}>
                        <Checkbox size="small" checked={selected.includes(r.id)} onChange={() => toggle(r.id)} slotProps={{ input: { 'aria-label': `Select room ${r.number}` } }} />
                      </TableCell>
                    )}
                    <TableCell sx={{ fontWeight: 600 }}>{r.number}</TableCell>
                    <TableCell>{r.floor || '—'}</TableCell>
                    <TableCell>{r.roomType || '—'}</TableCell>
                    <TableCell>
                      <Chip size="small" variant="outlined" label={ROOM_STATUS_LABEL[r.status]} color={r.status === 'available' ? 'default' : r.status === 'out_of_order' ? 'error' : 'warning'} />
                    </TableCell>
                    <TableCell>{r.currentStay ? r.currentStay.guestName : <Typography component="span" variant="body2" color="text.secondary">{r.occupied ? 'Occupied' : 'Vacant'}</Typography>}</TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{r.deviceCount ? `${r.onlineDeviceCount} / ${r.deviceCount}` : '—'}</TableCell>
                    {(canEdit || canDelete) && (
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }} onClick={(e) => e.stopPropagation()}>
                        {canEdit && <Tooltip title="Edit"><IconButton size="small" aria-label={`Edit room ${r.number}`} onClick={() => setEditing(r)}><EditOutlined fontSize="small" /></IconButton></Tooltip>}
                        {canDelete && <Tooltip title="Delete"><IconButton size="small" aria-label={`Delete room ${r.number}`} onClick={() => setDeleting(r)}><DeleteOutlined fontSize="small" /></IconButton></Tooltip>}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
        {view === 'list' ? (
          <TablePagination component="div" count={list.data?.meta.total ?? 0} page={page} rowsPerPage={listPageSize} rowsPerPageOptions={[25, 50, 100, 200]} onPageChange={(_e, p) => setPage(p)} onRowsPerPageChange={(e) => { setListPageSize(Number(e.target.value)); setPage(0); }} />
        ) : (
          (list.data?.meta.total ?? 0) > MAP_PAGE_SIZE && (
            <TablePagination component="div" count={list.data?.meta.total ?? 0} page={page} rowsPerPage={MAP_PAGE_SIZE} rowsPerPageOptions={[]} onPageChange={(_e, p) => setPage(p)} />
          )
        )}
      </QueryState>
      <RoomDrawer hotel={hotel} roomId={openRoomId} onClose={() => setOpenRoomId(null)} onEdit={(r) => setEditing(r)} />
      <RoomImportDialog hotelId={hotelId} open={importing} onClose={() => setImporting(false)} />
      <RoomFormDialog hotelId={hotelId} open={creating || !!editing} room={editing} onClose={() => { setCreating(false); setEditing(null); }} />
      <ConfirmDialog
        open={!!deleting}
        title={`Delete room ${deleting?.number ?? ''}?`}
        message={[deleting?.currentStay ? `${deleting.currentStay.guestName} is checked in and the stay history will be deleted.` : '', deleting?.deviceCount ? `The ${deleting.deviceCount} TV(s) in this room stay enrolled but will no longer be assigned to a room.` : 'This room will be removed.'].filter(Boolean).join(' ')}
        confirmLabel="Delete"
        destructive
        onConfirm={() => remove.mutateAsync(deleting!.id)}
        onClose={() => setDeleting(null)}
      />
    </Card>
  );
}
