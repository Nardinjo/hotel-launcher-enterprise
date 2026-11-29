import { useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CardHeader,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import { XMLTV_MAX_BYTES, type ChannelLineup, type EpgImportResult, type Programme } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { QueryState } from '../../components/QueryState';
import { useChannels, useGuide, useIptvMutations } from '../../hooks/iptvQueries';
import { formatDateTime } from '../../utils/format';
import { GuideStatusChip } from './guideStatus';

const WINDOW_HOURS = 4;
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
/** A datetime-local value (local time, minutes) for a Date. */
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

function ProgrammeCell({ p }: { p: Programme | undefined }) {
  if (!p) return <TableCell><Typography variant="body2" color="text.secondary">—</Typography></TableCell>;
  return (
    <TableCell>
      <Typography variant="body2" sx={{ fontWeight: 500 }}>{p.title}</Typography>
      <Typography variant="caption" color="text.secondary">{time(p.start)}–{time(p.end)}{p.category ? ` · ${p.category}` : ''}</Typography>
    </TableCell>
  );
}

export function GuideTab({ lineup, editable }: { lineup: ChannelLineup; editable: boolean }) {
  const { importEpg } = useIptvMutations();
  const input = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<EpgImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState(() => localInput(new Date()));
  const atIso = useMemo(() => (at ? new Date(at).toISOString() : new Date().toISOString()), [at]);
  const channels = useChannels(lineup.id);
  const guide = useGuide(lineup.id, atIso, WINDOW_HOURS);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setResult(null);
    if (file.size > XMLTV_MAX_BYTES) return setError(`The file is larger than ${XMLTV_MAX_BYTES / 1024 / 1024} MB.`);
    try {
      setResult(await importEpg.mutateAsync({ id: lineup.id, file }));
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  // Programme on at the chosen time, and the one after it, per channel.
  const nowNext = useMemo(() => {
    const at = new Date(atIso).getTime();
    const byChannel = new Map<string, Programme[]>();
    for (const p of guide.data?.programmes ?? []) byChannel.set(p.channelId, [...(byChannel.get(p.channelId) ?? []), p]);
    const out = new Map<string, { now?: Programme; next?: Programme }>();
    for (const [id, list] of byChannel) {
      list.sort((a, b) => a.start.localeCompare(b.start));
      const now = list.find((p) => new Date(p.start).getTime() <= at && new Date(p.end).getTime() > at);
      const next = list.find((p) => new Date(p.start).getTime() > at);
      out.set(id, { now, next });
    }
    return out;
  }, [guide.data, atIso]);

  const epg = lineup.epg;
  return (
    <Stack spacing={2}>
      <Card>
        <CardHeader
          title="Programme guide"
          subheader="Import an XMLTV file (plain or .gz) from your provider. Programmes are matched to channels by guide id and kept for the next 14 days; import again to extend it."
          action={editable && (
            <>
              <input ref={input} type="file" accept=".xml,.gz,.xmltv,text/xml,application/xml,application/gzip" hidden aria-label="Guide file"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void upload(f); }} />
              <Button variant="contained" startIcon={<UploadFileOutlined />} loading={importEpg.isPending} onClick={() => input.current?.click()}>Import XMLTV</Button>
            </>
          )}
        />
        <CardContent sx={{ pt: 0 }}>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          {result && (
            <Alert severity="success" sx={{ mb: 2 }} onClose={() => setResult(null)}>
              Imported {result.programmes.toLocaleString()} programmes for {result.channelsWithGuide} channels
              {result.from && result.to ? `, ${formatDateTime(result.from)} to ${formatDateTime(result.to)}` : ''}.
              {result.unmatchedEpgIds.length > 0 && (
                <> The guide also lists {result.unmatchedEpgIds.length === 1 ? 'a channel id' : `${result.unmatchedEpgIds.length === 100 ? '100 or more' : result.unmatchedEpgIds.length} channel ids`} that no channel here uses:{' '}
                  <code>{result.unmatchedEpgIds.slice(0, 5).join(', ')}</code>{result.unmatchedEpgIds.length > 5 ? ' and more' : ''}. Set a channel's guide id to match, then import again, to show its programmes.</>
              )}
            </Alert>
          )}
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
            <GuideStatusChip lineup={lineup} />
            <Typography variant="body2" color="text.secondary">
              {epg
                ? `${epg.programmes.toLocaleString()} programmes for ${epg.channelsWithGuide} of ${lineup.channelCount} channels${epg.to ? `, until ${formatDateTime(epg.to)}` : ''}. Last import: ${epg.sourceName}, ${formatDateTime(epg.importedAt)}.`
                : 'No guide yet. TVs show channel names without programme information.'}
            </Typography>
          </Stack>
        </CardContent>
      </Card>

      <Card>
        <CardHeader
          title="What's on"
          action={<TextField size="small" type="datetime-local" label="At" value={at} onChange={(e) => setAt(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />}
        />
        <QueryState isLoading={channels.isLoading || guide.isLoading} error={channels.error ?? guide.error} onRetry={() => { void channels.refetch(); void guide.refetch(); }}>
          {(channels.data ?? []).length === 0 ? (
            <Typography variant="body2" color="text.secondary" sx={{ p: 3 }}>No channels in this lineup.</Typography>
          ) : (
            <TableContainer sx={{ maxHeight: 'calc(100vh - 360px)' }}>
              <Table size="small" stickyHeader>
                <TableHead>
                  <TableRow>
                    <TableCell align="right" sx={{ width: 64 }}>No.</TableCell>
                    <TableCell>Channel</TableCell>
                    <TableCell>On now</TableCell>
                    <TableCell>Next</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {(channels.data ?? []).map((c) => {
                    const slot = nowNext.get(c.id) ?? {};
                    return (
                      <TableRow key={c.id} sx={{ opacity: c.enabled ? 1 : 0.6 }}>
                        <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>{c.number}</TableCell>
                        <TableCell>
                          <Typography variant="body2">{c.name}</Typography>
                          {!c.epgId && <Typography variant="caption" color="text.secondary">No guide id</Typography>}
                        </TableCell>
                        <ProgrammeCell p={slot.now} />
                        <ProgrammeCell p={slot.next} />
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </QueryState>
        <Box sx={{ p: 1 }} />
      </Card>
    </Stack>
  );
}
