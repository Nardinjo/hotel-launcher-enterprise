import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Button,
  Card,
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
import AddIcon from '@mui/icons-material/Add';
import SearchIcon from '@mui/icons-material/Search';
import type { HotelListParams } from '../../api/fleet';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { Can } from '../../components/RequirePermission';
import { SortableHeader } from '../../components/SortableHeader';
import { useAuth } from '../../context/AuthContext';
import { useDebounce } from '../../hooks/useDebounce';
import { useHotelList } from '../../hooks/fleetQueries';
import { useFleetRealtime } from '../../hooks/useFleetRealtime';
import { HotelFormDialog } from './HotelFormDialog';

export function HotelsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  useFleetRealtime();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'' | 'active' | 'inactive'>('');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(25);
  const [sort, setSort] = useState<HotelListParams['sort']>('name');
  const [order, setOrder] = useState<'asc' | 'desc'>('asc');
  const [creating, setCreating] = useState(false);
  const debounced = useDebounce(search);
  const list = useHotelList({ page: page + 1, pageSize, sort, order, search: debounced || undefined, status: status || undefined });
  const onSort = (c: HotelListParams['sort'], o: 'asc' | 'desc') => { setSort(c); setOrder(o); };

  return (
    <>
      <PageHeader
        title="Hotels"
        subtitle="Properties, their rooms and their TVs."
        actions={
          user?.allHotels && (
            <Can permissions={['hotels.create']}>
              <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>New hotel</Button>
            </Can>
          )
        }
      />
      <Card>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ p: 2 }}>
          <TextField
            placeholder="Search by name, code or city"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            sx={{ flex: 1 }}
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }, htmlInput: { 'aria-label': 'Search hotels' } }}
          />
          <TextField select label="Status" value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPage(0); }} sx={{ minWidth: 160 }}>
            <MenuItem value="">All</MenuItem>
            <MenuItem value="active">Active</MenuItem>
            <MenuItem value="inactive">Inactive</MenuItem>
          </TextField>
        </Stack>
        <QueryState isLoading={list.isLoading} error={list.error} onRetry={() => void list.refetch()}>
          <TableContainer>
            <Table>
              <TableHead>
                <TableRow>
                  <SortableHeader label="Hotel" column="name" sort={sort} order={order} onSort={onSort} />
                  <SortableHeader label="Code" column="code" sort={sort} order={order} onSort={onSort} />
                  <SortableHeader label="City" column="city" sort={sort} order={order} onSort={onSort} />
                  <TableCell align="right">Rooms</TableCell>
                  <TableCell align="right">TVs online</TableCell>
                  <TableCell>Status</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {list.data?.data.map((h) => (
                  <TableRow key={h.id} hover sx={{ cursor: 'pointer' }} onClick={() => navigate(`/fleet/hotels/${h.id}`)}>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{h.name}</Typography>
                      <Typography variant="caption" color="text.secondary">{h.timezone}</Typography>
                    </TableCell>
                    <TableCell sx={{ fontFamily: 'monospace' }}>{h.code}</TableCell>
                    <TableCell>{[h.city, h.country].filter(Boolean).join(', ') || '—'}</TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{h.roomCount}</TableCell>
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>{h.onlineCount} / {h.deviceCount}</TableCell>
                    <TableCell><Chip size="small" variant="outlined" color={h.status === 'active' ? 'success' : 'default'} label={h.status === 'active' ? 'Active' : 'Inactive'} /></TableCell>
                  </TableRow>
                ))}
                {list.data?.data.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6}>
                      <Box sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
                        {search || status ? 'No hotels match these filters.' : 'No hotels yet. Create the first one to start enrolling TVs.'}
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
      <HotelFormDialog open={creating} hotel={null} onClose={() => setCreating(false)} onSaved={(h) => navigate(`/fleet/hotels/${h.id}`)} />
    </>
  );
}
