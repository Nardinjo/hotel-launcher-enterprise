import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, CardContent, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { NewSharedItemDialog } from '../../components/NewSharedItemDialog';
import { PageHeader } from '../../components/PageHeader';
import { QueryState } from '../../components/QueryState';
import { useAuth } from '../../context/AuthContext';
import { useIptvMutations, useLineups } from '../../hooks/iptvQueries';
import { formatRelative } from '../../utils/format';
import { GuideStatusChip } from './guideStatus';

export function LineupsPage() {
  const { can } = useAuth();
  const lineups = useLineups();
  const { create } = useIptvMutations();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const list = lineups.data ?? [];
  return (
    <>
      <PageHeader
        title="TV channels"
        subtitle="A channel lineup is the list of live TV channels guests can watch, with its programme guide. Each hotel uses one lineup; its TVs pick up changes within seconds."
        actions={can('iptv.manage') && <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>New lineup</Button>}
      />
      <QueryState isLoading={lineups.isLoading} error={lineups.error} onRetry={() => void lineups.refetch()}>
        {list.length === 0 ? (
          <Card>
            <CardContent sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
              No channel lineups yet. Create one, import your provider's M3U playlist, then choose the hotels that use it.
            </CardContent>
          </Card>
        ) : (
          <Card>
            <TableContainer>
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell>Lineup</TableCell>
                    <TableCell align="right">Channels</TableCell>
                    <TableCell>Programme guide</TableCell>
                    <TableCell>Hotels</TableCell>
                    <TableCell>Last change</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {list.map((l) => (
                    <TableRow key={l.id} hover sx={{ cursor: 'pointer' }} onClick={() => void navigate(`/iptv/${l.id}`)}>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{l.name}</Typography>
                        {l.description && <Typography variant="caption" color="text.secondary">{l.description}</Typography>}
                      </TableCell>
                      <TableCell align="right">
                        {l.enabledCount}
                        {l.enabledCount !== l.channelCount && <Typography component="span" variant="body2" color="text.secondary"> of {l.channelCount}</Typography>}
                      </TableCell>
                      <TableCell><GuideStatusChip lineup={l} /></TableCell>
                      <TableCell>{l.hotels.length ? l.hotels.map((h) => h.name).join(', ') : <Typography variant="body2" color="text.secondary">None</Typography>}</TableCell>
                      <TableCell>
                        <Typography variant="body2">{formatRelative(l.updatedAt)}</Typography>
                        {l.updatedBy && <Typography variant="caption" color="text.secondary">{l.updatedBy}</Typography>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Card>
        )}
      </QueryState>
      <NewSharedItemDialog
        open={creating}
        onClose={() => setCreating(false)}
        title="New channel lineup"
        blankLabel="No channels"
        copyable={list}
        creating={create.isPending}
        onCreate={async (v) => void navigate(`/iptv/${(await create.mutateAsync(v)).id}`)}
      />
    </>
  );
}
