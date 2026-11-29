import { useEffect, useState, type KeyboardEvent } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { Alert, Box, Button, Card, CardContent, Chip, Grid, LinearProgress, Snackbar, Stack, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import DownloadOutlined from '@mui/icons-material/DownloadOutlined';
import { ASSIST_CONSENT_SECONDS, ASSIST_MAX_MINUTES, type AssistKey, type AssistSession } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { useAssistLive, useAssistMutations, useAssistSession, type LiveFrame } from '../../hooks/assistQueries';
import { formatDateTime, formatRelative } from '../../utils/format';
import { END_REASON_LABELS, formatBytes, keyFromKeyboard, reachNotes, sessionDuration } from '../../utils/assist';
import { AssistStatusChip } from './AssistStatusChip';
import { RemotePad } from './RemotePad';

/** A frame older than this means the TV stopped sending, e.g. another app is in front. */
const STALE_MS = 4_000;

function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

function Screen({ session, frame, now, onKey }: { session: AssistSession; frame: LiveFrame | null; now: number; onKey: (k: AssistKey) => void }) {
  const stale = frame ? now - Date.parse(frame.at) > STALE_MS : false;
  const message =
    session.status === 'ended' ? 'The session has ended.'
      : session.status === 'waiting_consent' ? 'The picture appears once the guest allows it.'
        : !frame ? 'Waiting for the first picture from the TV…'
          : stale ? (session.capabilities?.screen === 'launcher' ? "Picture paused: an app other than the hotel's screens is in front." : 'Picture paused: the TV has not sent a new frame.')
            : null;
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (session.status !== 'active') return;
    const key = keyFromKeyboard(e.nativeEvent);
    if (!key) return;
    e.preventDefault();
    onKey(key);
  };
  return (
    <Box
      tabIndex={0}
      onKeyDown={onKeyDown}
      aria-label="TV screen. Focus it to control the TV with your keyboard."
      sx={{
        position: 'relative',
        aspectRatio: frame ? `${frame.width} / ${frame.height}` : '16 / 9',
        bgcolor: 'common.black',
        borderRadius: 1,
        overflow: 'hidden',
        outline: 'none',
        '&:focus-visible': { boxShadow: (t) => `0 0 0 3px ${t.palette.primary.main}` },
        '&:focus': { boxShadow: (t) => `0 0 0 3px ${t.palette.primary.main}` },
      }}
    >
      {frame && session.status !== 'ended' && (
        <Box component="img" src={frame.url} alt={`Screen of ${session.deviceName}`} sx={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block', opacity: stale ? 0.4 : 1 }} />
      )}
      {message && (
        <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', p: 3, textAlign: 'center' }}>
          <Typography sx={{ color: 'common.white', textShadow: '0 1px 3px rgba(0,0,0,.8)' }}>{message}</Typography>
        </Box>
      )}
    </Box>
  );
}

function LogsCard({ session }: { session: AssistSession }) {
  const { collectLogs, downloadLogs } = useAssistMutations();
  const [error, setError] = useState<string | null>(null);
  const collect = async () => {
    setError(null);
    try {
      await collectLogs.mutateAsync(session.id);
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  const download = async () => {
    setError(null);
    try {
      await downloadLogs.mutateAsync(session.id);
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <Card>
      <CardContent>
        <Typography variant="h6" sx={{ mb: 1 }}>Logs</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Hotel Launcher's own recent log from the TV, for troubleshooting. Other apps' logs are not included.
        </Typography>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {session.logsCollectedAt && (
          <Typography variant="body2" sx={{ mb: 2 }}>
            Collected {formatRelative(session.logsCollectedAt)} · {formatBytes(session.logsBytes ?? 0)}
          </Typography>
        )}
        <Stack direction="row" spacing={1}>
          {session.status === 'active' && (
            <Button variant="outlined" onClick={() => void collect()} loading={collectLogs.isPending}>
              {session.logsCollectedAt ? 'Collect again' : 'Collect logs'}
            </Button>
          )}
          {session.logsCollectedAt && (
            <Button startIcon={<DownloadOutlined />} onClick={() => void download()} loading={downloadLogs.isPending}>Download</Button>
          )}
        </Stack>
        {session.status !== 'active' && !session.logsCollectedAt && (
          <Typography variant="body2" color="text.secondary">Logs can be collected while the session is live.</Typography>
        )}
      </CardContent>
    </Card>
  );
}

function SessionView({ session }: { session: AssistSession }) {
  const now = useNow();
  const { end } = useAssistMutations();
  const live = useAssistLive(session.id, session.status !== 'ended');
  const [keyError, setKeyError] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);

  const press = async (key: AssistKey) => {
    const result = await live.press(key);
    setKeyError(result.ok ? null : (result.error ?? 'The TV could not press that key'));
  };
  const consentLeft = Math.max(0, ASSIST_CONSENT_SECONDS - Math.floor((now - Date.parse(session.startedAt)) / 1000));
  const notes = session.status === 'active' ? reachNotes(session.capabilities) : [];
  const place = [session.hotelName, session.roomNumber ? `Room ${session.roomNumber}` : null].filter(Boolean).join(' · ');

  return (
    <>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ mb: 3, alignItems: { md: 'center' } }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <Typography variant="h5" noWrap>{session.deviceName}</Typography>
            <AssistStatusChip session={session} />
          </Stack>
          <Typography variant="body2" color="text.secondary">
            {place || 'Unassigned'} · started by {session.startedBy ?? 'a deleted user'} {formatRelative(session.startedAt)} · {sessionDuration(session, now)}
          </Typography>
        </Box>
        {session.status !== 'ended' && <Button color="error" variant="contained" onClick={() => setConfirmEnd(true)}>End session</Button>}
      </Stack>

      {live.joinError && session.status !== 'ended' && <Alert severity="error" sx={{ mb: 2 }}>{live.joinError}</Alert>}
      {live.lost && session.status !== 'ended' && <Alert severity="warning" sx={{ mb: 2 }}>Live connection lost. Reconnecting…</Alert>}
      {session.status === 'waiting_consent' && (
        <Alert severity="info" sx={{ mb: 2 }}>
          The TV is asking the guest{session.roomNumber ? ` in room ${session.roomNumber}` : ''} to allow this. It declines on its own after {consentLeft} s if nobody answers.
          <LinearProgress variant="determinate" value={(consentLeft / ASSIST_CONSENT_SECONDS) * 100} sx={{ mt: 1 }} aria-label="Time left for the guest to answer" />
        </Alert>
      )}
      {session.status === 'ended' && (
        <Alert severity={session.endReason === 'ended_by_staff' ? 'success' : 'info'} sx={{ mb: 2 }}>
          {session.endReason ? END_REASON_LABELS[session.endReason] : 'Ended'}
          {session.endedAt ? ` · ${formatDateTime(session.endedAt)}` : ''} · {session.keyCount} {session.keyCount === 1 ? 'key' : 'keys'} pressed.
        </Alert>
      )}
      {notes.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {notes.map((n) => <Box key={n}>{n}</Box>)}
        </Alert>
      )}

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, lg: 8 }}>
          <Card>
            <CardContent>
              <Screen session={session} frame={live.frame} now={now} onKey={(k) => void press(k)} />
              <Stack direction="row" spacing={1} sx={{ mt: 1.5, alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
                {session.capabilities?.foregroundApp && <Chip size="small" variant="outlined" label={`In front: ${session.capabilities.foregroundApp}`} />}
                {live.frame && session.status === 'active' && (
                  <Typography variant="caption" color="text.secondary">{live.frame.width}×{live.frame.height} · updated {formatRelative(live.frame.at)}</Typography>
                )}
                <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>The screen is not recorded. Sessions end after {ASSIST_MAX_MINUTES} minutes.</Typography>
              </Stack>
            </CardContent>
          </Card>
        </Grid>
        <Grid size={{ xs: 12, lg: 4 }}>
          <Stack spacing={2}>
            <Card>
              <CardContent>
                <Typography variant="h6" sx={{ mb: 2 }}>Remote</Typography>
                <RemotePad onPress={(k) => void press(k)} disabled={session.status !== 'active'} />
              </CardContent>
            </Card>
            <LogsCard session={session} />
          </Stack>
        </Grid>
      </Grid>

      <Snackbar open={!!keyError} autoHideDuration={5000} onClose={() => setKeyError(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert severity="warning" onClose={() => setKeyError(null)} variant="filled">{keyError}</Alert>
      </Snackbar>
      <ConfirmDialog
        open={confirmEnd}
        title="End remote assistance?"
        message={`${session.deviceName} stops sharing its screen and the notice disappears for the guest.`}
        confirmLabel="End session"
        destructive
        onConfirm={() => end.mutateAsync(session.id)}
        onClose={() => setConfirmEnd(false)}
      />
    </>
  );
}

export function AssistPage() {
  const { id = '' } = useParams();
  const query = useAssistSession(id);
  return (
    <>
      <Button component={RouterLink} to="/assist" startIcon={<ArrowBackIcon />} sx={{ mb: 2 }}>All sessions</Button>
      <QueryState isLoading={query.isLoading} error={query.error} onRetry={() => void query.refetch()}>
        {query.data && <SessionView session={query.data} />}
      </QueryState>
    </>
  );
}
