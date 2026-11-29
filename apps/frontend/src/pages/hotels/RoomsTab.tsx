import { useState } from 'react';
import {
  Box,
  Button,
  Card,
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
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import EditOutlined from '@mui/icons-material/EditOutlined';
import FileDownloadOutlined from '@mui/icons-material/FileDownloadOutlined';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import SearchIcon from '@mui/icons-material/Search';
import type { Room } from '@hle/shared';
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
import { RoomImportDialog } from './RoomImportDialog';

export function RoomsTab({ hotelId, hotelCode }: { hotelId: string; hotelCode?: string }) {
  const { can } = useAuth();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'' | Room['status']>('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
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
  const list = useRoomList(hotelId, { page: page + 1, pageSize, sort, order, search: debounced || undefined, status: status || undefined });
  const { remove } = useRoomMutations(hotelId);
  const onSort = (c: RoomListParams['sort'], o: 'asc' | 'desc') => { setSort(c); setOrder(o); };
  const canEdit = can('rooms.update');
  const canDelete = can('rooms.delete');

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
        <TextField select label="Status" value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPage(0); }} sx={{ minWidth: 160 }}>
          <MenuItem value="">All</MenuItem>
          {ROOM_STATUSES.map((s) => <MenuItem key={s} value={s}>{ROOM_STATUS_LABEL[s]}</MenuItem>)}
        </TextField>
        <Button variant="outlined" startIcon={<FileDownloadOutlined />} onClick={() => void exportRooms()} sx={{ flexShrink: 0 }}>Export</Button>
        {can('rooms.create') && can('rooms.update') && (
          <Button variant="outlined" startIcon={<UploadFileOutlined />} onClick={() => setImporting(true)} sx={{ flexShrink: 0 }}>Import</Button>
        )}
        {can('rooms.create') && <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)} sx={{ flexShrink: 0 }}>Add room</Button>}
      </Stack>
      {exportError && <Box sx={{ px: 2, pb: 1, color: 'error.main' }}><Typography variant="body2">{exportError}</Typography></Box>}
      <QueryState isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                <SortableHeader label="Room" column="number" sort={sort} order={order} onSort={onSort} />
                <SortableHeader label="Floor" column="floor" sort={sort} order={order} onSort={onSort} />
                <SortableHeader label="Type" column="roomType" sort={sort} order={order} onSort={onSort} />
                <SortableHeader label="Status" column="status" sort={sort} order={order} onSort={onSort} />
                <TableCell>Guest</TableCell>
                <TableCell align="right">TVs</TableCell>
                {(canEdit || canDelete) && <TableCell align="right" />}
              </TableRow>
            </TableHead>
            <TableBody>
              {list.data?.data.map((r) => (
                <TableRow key={r.id} hover>
                  <TableCell sx={{ fontWeight: 600 }}>{r.number}</TableCell>
                  <TableCell>{r.floor || '—'}</TableCell>
                  <TableCell>{r.roomType || '—'}</TableCell>
                  <TableCell>
                    <Chip size="small" variant="outlined" label={ROOM_STATUS_LABEL[r.status]} color={r.status === 'available' ? 'default' : 'warning'} />
                  </TableCell>
                  <TableCell>{r.occupied ? 'Occupied' : 'Vacant'}</TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{r.deviceCount}</TableCell>
                  {(canEdit || canDelete) && (
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                      {canEdit && <Tooltip title="Edit"><IconButton size="small" aria-label={`Edit room ${r.number}`} onClick={() => setEditing(r)}><EditOutlined fontSize="small" /></IconButton></Tooltip>}
                      {canDelete && <Tooltip title="Delete"><IconButton size="small" aria-label={`Delete room ${r.number}`} onClick={() => setDeleting(r)}><DeleteOutlined fontSize="small" /></IconButton></Tooltip>}
                    </TableCell>
                  )}
                </TableRow>
              ))}
              {list.data?.data.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7}>
                    <Box sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>{search || status ? 'No rooms match these filters.' : 'No rooms yet.'}</Box>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
        <TablePagination component="div" count={list.data?.meta.total ?? 0} page={page} rowsPerPage={pageSize} rowsPerPageOptions={[25, 50, 100, 200]} onPageChange={(_e, p) => setPage(p)} onRowsPerPageChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); }} />
      </QueryState>
      <RoomImportDialog hotelId={hotelId} open={importing} onClose={() => setImporting(false)} />
      <RoomFormDialog hotelId={hotelId} open={creating || !!editing} room={editing} onClose={() => { setCreating(false); setEditing(null); }} />
      <ConfirmDialog
        open={!!deleting}
        title={`Delete room ${deleting?.number ?? ''}?`}
        message={deleting?.deviceCount ? `The ${deleting.deviceCount} TV(s) in this room stay enrolled but will no longer be assigned to a room.` : 'This room will be removed.'}
        confirmLabel="Delete"
        destructive
        onConfirm={() => remove.mutateAsync(deleting!.id)}
        onClose={() => setDeleting(null)}
      />
    </Card>
  );
}
