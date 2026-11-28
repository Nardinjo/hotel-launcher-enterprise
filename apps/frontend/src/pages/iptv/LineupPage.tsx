import { useState } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Link, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import type { ChannelLineup } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { HotelAssignmentCard } from '../../components/HotelAssignmentCard';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useIptvMutations, useLineup } from '../../hooks/iptvQueries';
import { ChannelsTab } from './ChannelsTab';
import { GuideTab } from './GuideTab';
import { GuideStatusChip } from './guideStatus';

type LineupTab = 'channels' | 'guide' | 'hotels';

function DetailsDialog({ lineup, open, onClose }: { lineup: ChannelLineup; open: boolean; onClose: () => void }) {
  const { update } = useIptvMutations();
  const [name, setName] = useState(lineup.name);
  const [description, setDescription] = useState(lineup.description);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await update.mutateAsync({ id: lineup.id, body: { name: name.trim(), description: description.trim() } });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <Dialog open={open} onClose={update.isPending ? undefined : onClose} maxWidth="xs" fullWidth slotProps={{ transition: { onEnter: () => { setName(lineup.name); setDescription(lineup.description); setError(null); } } }}>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <DialogTitle>Lineup details</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} required slotProps={{ htmlInput: { maxLength: 120 } }} />
            <TextField label="Description" value={description} onChange={(e) => setDescription(e.target.value)} multiline minRows={2} slotProps={{ htmlInput: { maxLength: 500 } }} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={update.isPending}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={!name.trim()} loading={update.isPending}>Save</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

export function LineupPage() {
  const { lineupId = '' } = useParams();
  const navigate = useNavigate();
  const { can } = useAuth();
  const query = useLineup(lineupId);
  const m = useIptvMutations();
  const [tab, setTab] = useState<LineupTab>('channels');
  const [editingDetails, setEditingDetails] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const lineup = query.data;
  const editable = can('iptv.manage');

  return (
    <QueryState isLoading={query.isLoading} error={query.error} onRetry={() => void query.refetch()}>
      {lineup && (
        <>
          <Link component={RouterLink} to="/iptv" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, mb: 1 }}><ArrowBackIcon fontSize="small" /> TV channels</Link>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ mb: 2, alignItems: { md: 'flex-end' }, justifyContent: 'space-between' }}>
            <Box>
              <Typography variant="h5" component="h1">{lineup.name}</Typography>
              {lineup.description && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{lineup.description}</Typography>}
              <Stack direction="row" spacing={1.5} sx={{ mt: 1, alignItems: 'center' }}>
                <Typography variant="body2">{lineup.enabledCount} of {lineup.channelCount} channels on TVs</Typography>
                <GuideStatusChip lineup={lineup} />
                <Typography variant="body2" color="text.secondary">Version {lineup.version}</Typography>
              </Stack>
            </Box>
            {editable && (
              <Stack direction="row" spacing={1}>
                <Button onClick={() => setEditingDetails(true)}>Edit details</Button>
                <Button color="error" onClick={() => setConfirmDelete(true)}>Delete</Button>
              </Stack>
            )}
          </Stack>
          <Tabs value={tab} onChange={(_e, v: LineupTab) => setTab(v)} sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}>
            <Tab value="channels" label={`Channels (${lineup.channelCount})`} />
            <Tab value="guide" label="Programme guide" />
            <Tab value="hotels" label={`Hotels (${lineup.hotels.length})`} />
          </Tabs>
          {tab === 'channels' && <ChannelsTab lineup={lineup} editable={editable} />}
          {tab === 'guide' && <GuideTab lineup={lineup} editable={editable} />}
          {tab === 'hotels' && (
            <HotelAssignmentCard
              assigned={lineup.hotels.map((h) => h.id)}
              intro="A hotel uses one channel lineup. Choosing this lineup for a hotel moves it off its current one; clearing a hotel removes live TV from its TVs."
              canAssign={editable}
              describe={(h) => (h.lineupId && h.lineupId !== lineup.id ? `now uses ${h.lineupName}` : !h.lineupId ? 'no live TV' : '')}
              onSave={(hotelIds) => m.setHotels.mutateAsync({ id: lineup.id, hotelIds })}
              saving={m.setHotels.isPending}
            />
          )}
          <DetailsDialog lineup={lineup} open={editingDetails} onClose={() => setEditingDetails(false)} />
          <ConfirmDialog
            open={confirmDelete}
            title={`Delete ${lineup.name}?`}
            message="The lineup, its channels and its programme guide are deleted. Hotels must use another lineup first."
            confirmLabel="Delete"
            destructive
            onConfirm={async () => { await m.remove.mutateAsync(lineup.id); void navigate('/iptv'); }}
            onClose={() => setConfirmDelete(false)}
          />
        </>
      )}
    </QueryState>
  );
}
