import { useMemo, useState } from 'react';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  Checkbox,
  IconButton,
  InputAdornment,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditOutlined from '@mui/icons-material/EditOutlined';
import FileDownloadOutlined from '@mui/icons-material/FileDownloadOutlined';
import SearchIcon from '@mui/icons-material/Search';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import { CHANNEL_NUMBER_MAX, type Channel, type ChannelLineup } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { iptvApi, type ChannelBulkAction } from '../../api/iptv';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { useChannels, useIptvMutations } from '../../hooks/iptvQueries';
import { useDebounce } from '../../hooks/useDebounce';
import { SpacerRow, useVirtualRows } from '../../components/VirtualRows';
import { ChannelDialog } from './ChannelDialog';
import { M3uImportDialog } from './M3uImportDialog';

const BULK_DONE: Record<ChannelBulkAction, string> = { enable: 'shown on TVs', disable: 'hidden from TVs', delete: 'deleted' };

export function ChannelsTab({ lineup, editable }: { lineup: ChannelLineup; editable: boolean }) {
  const [search, setSearch] = useState('');
  const debounced = useDebounce(search.trim());
  const channels = useChannels(lineup.id, debounced);
  const { bulk, updateChannel } = useIptvMutations();
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<Channel | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const list = useMemo(() => channels.data ?? [], [channels.data]);
  const rows = useVirtualRows(list.length, 49);
  const visibleSelected = selected.filter((id) => list.some((c) => c.id === id));
  const allChecked = list.length > 0 && visibleSelected.length === list.length;
  // Next number after the highest one, for a new channel; the server checks it is free.
  const nextNumber = Math.min(CHANNEL_NUMBER_MAX, Math.max(0, ...list.map((c) => c.number)) + 1);

  const runBulk = async (action: ChannelBulkAction) => {
    setMessage(null);
    try {
      const r = await bulk.mutateAsync({ id: lineup.id, action, ids: visibleSelected });
      setSelected([]);
      setMessage({ ok: true, text: `${r.affected} ${r.affected === 1 ? 'channel' : 'channels'} ${BULK_DONE[action]}.` });
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
    }
  };
  const toggleEnabled = async (c: Channel) => {
    setMessage(null);
    try {
      await updateChannel.mutateAsync({ id: lineup.id, channelId: c.id, body: { enabled: !c.enabled } });
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
    }
  };
  const exportM3u = async () => {
    setMessage(null);
    try {
      await iptvApi.exportM3u(lineup.id);
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
    }
  };

  return (
    <Card>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ p: 2, alignItems: { md: 'center' } }}>
        <TextField
          size="small"
          placeholder="Search name, category or guide id"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          sx={{ flex: 1, maxWidth: { md: 420 } }}
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }, htmlInput: { 'aria-label': 'Search channels' } }}
        />
        <Box sx={{ flex: 1 }} />
        <Button startIcon={<FileDownloadOutlined />} onClick={() => void exportM3u()} disabled={lineup.channelCount === 0}>Export M3U</Button>
        {editable && <Button variant="outlined" startIcon={<UploadFileOutlined />} onClick={() => setImporting(true)}>Import M3U</Button>}
        {editable && <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing('new')}>Add channel</Button>}
      </Stack>
      {editable && visibleSelected.length > 0 && (
        <Stack direction="row" spacing={1} useFlexGap sx={{ px: 2, py: 1.5, alignItems: 'center', bgcolor: 'action.selected', flexWrap: 'wrap' }} role="region" aria-label="Bulk actions">
          <Typography variant="body2" sx={{ fontWeight: 600, mr: 1 }}>{visibleSelected.length} selected</Typography>
          <Button size="small" variant="outlined" loading={bulk.isPending} onClick={() => void runBulk('enable')}>Show on TVs</Button>
          <Button size="small" variant="outlined" loading={bulk.isPending} onClick={() => void runBulk('disable')}>Hide from TVs</Button>
          <Button size="small" color="error" onClick={() => setConfirmDelete(true)}>Delete</Button>
        </Stack>
      )}
      {message && <Alert severity={message.ok ? 'success' : 'error'} onClose={() => setMessage(null)} sx={{ mx: 2, mb: 1 }}>{message.text}</Alert>}
      <QueryState isLoading={channels.isLoading} error={channels.error} onRetry={() => void channels.refetch()}>
        {list.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ p: 4, textAlign: 'center' }}>
            {debounced ? 'No channels match your search.' : 'No channels yet. Import an M3U playlist or add channels one by one.'}
          </Typography>
        ) : (
          <TableContainer ref={rows.scrollRef} sx={{ maxHeight: 'calc(100vh - 320px)' }}>
            <Table size="small" stickyHeader {...rows.tableProps}>
              <TableHead>
                <TableRow>
                  {editable && (
                    <TableCell padding="checkbox">
                      <Checkbox
                        checked={allChecked}
                        indeterminate={visibleSelected.length > 0 && !allChecked}
                        onChange={() => setSelected(allChecked ? [] : list.map((c) => c.id))}
                        slotProps={{ input: { 'aria-label': 'Select all channels' } }}
                      />
                    </TableCell>
                  )}
                  <TableCell align="right" sx={{ width: 64 }}>No.</TableCell>
                  <TableCell>Channel</TableCell>
                  <TableCell>Category</TableCell>
                  <TableCell>Language</TableCell>
                  <TableCell>Guide id</TableCell>
                  <TableCell>Stream</TableCell>
                  <TableCell>On TVs</TableCell>
                  {editable && <TableCell padding="checkbox" />}
                </TableRow>
              </TableHead>
              <TableBody>
                <SpacerRow height={rows.padTop} colSpan={editable ? 9 : 7} />
                {rows.indexes.map((i) => list[i]!).map((c, n) => (
                  <TableRow key={c.id} ref={rows.measure} data-index={rows.indexes[n]} hover selected={selected.includes(c.id)} sx={{ opacity: c.enabled ? 1 : 0.6 }}>
                    {editable && (
                      <TableCell padding="checkbox">
                        <Checkbox
                          checked={selected.includes(c.id)}
                          onChange={() => setSelected((s) => (s.includes(c.id) ? s.filter((x) => x !== c.id) : [...s, c.id]))}
                          slotProps={{ input: { 'aria-label': `Select ${c.name}` } }}
                        />
                      </TableCell>
                    )}
                    <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{c.number}</TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                        <Avatar src={c.logoUrl ?? undefined} variant="rounded" alt="" sx={{ width: 32, height: 32, bgcolor: 'action.hover', color: 'text.secondary', fontSize: 13 }}
                          slotProps={{ img: { loading: 'lazy', referrerPolicy: 'no-referrer' } }}>
                          {c.name.slice(0, 2).toUpperCase()}
                        </Avatar>
                        <Typography variant="body2">{c.name}</Typography>
                      </Stack>
                    </TableCell>
                    <TableCell>{c.category}</TableCell>
                    <TableCell sx={{ textTransform: 'uppercase' }}>{c.language}</TableCell>
                    <TableCell sx={{ fontFamily: 'monospace', fontSize: 12 }}>{c.epgId}</TableCell>
                    <TableCell sx={{ maxWidth: 280 }}>
                      <Tooltip title={c.streamUrl}><Typography variant="body2" noWrap sx={{ fontFamily: 'monospace', fontSize: 12 }}>{c.streamUrl}</Typography></Tooltip>
                    </TableCell>
                    <TableCell>
                      <Switch size="small" checked={c.enabled} disabled={!editable} onChange={() => void toggleEnabled(c)} slotProps={{ input: { 'aria-label': `Show ${c.name} on TVs` } }} />
                    </TableCell>
                    {editable && (
                      <TableCell padding="checkbox">
                        <IconButton size="small" aria-label={`Edit ${c.name}`} onClick={() => setEditing(c)}><EditOutlined fontSize="small" /></IconButton>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
                <SpacerRow height={rows.padBottom} colSpan={editable ? 9 : 7} />
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </QueryState>
      <ChannelDialog open={editing !== null} lineupId={lineup.id} channel={editing === 'new' ? null : editing} nextNumber={nextNumber} onClose={() => setEditing(null)} />
      <M3uImportDialog lineupId={lineup.id} open={importing} onClose={() => setImporting(false)} />
      <ConfirmDialog
        open={confirmDelete}
        title={`Delete ${visibleSelected.length} ${visibleSelected.length === 1 ? 'channel' : 'channels'}?`}
        message="They disappear from the TVs of every hotel using this lineup. To take a channel off air for a while, hide it instead."
        confirmLabel="Delete"
        destructive
        onConfirm={() => runBulk('delete')}
        onClose={() => setConfirmDelete(false)}
      />
    </Card>
  );
}
