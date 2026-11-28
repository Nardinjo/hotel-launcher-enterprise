import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Radio, RadioGroup, Stack, Typography } from '@mui/material';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import { LINEUP_MAX_CHANNELS, M3U_MAX_BYTES, type M3uImportMode, type M3uImportResult } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { LineIssuesTable } from '../../components/LineIssuesTable';
import { useIptvMutations } from '../../hooks/iptvQueries';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function summary(r: M3uImportResult): string {
  const parts = [`${plural(r.created, 'new channel')}`, `${r.updated} updated`];
  if (r.removed) parts.push(`${r.removed} removed`);
  return `${plural(r.channels, 'channel')} in the playlist: ${parts.join(', ')}.${r.renumbered ? ` ${plural(r.renumbered, 'channel')} had no number or a taken one and get the next free numbers.` : ''}`;
}

/** Two steps: check the playlist (shows what would change and skipped entries), then import. */
export function M3uImportDialog({ lineupId, open, onClose }: { lineupId: string; open: boolean; onClose: () => void }) {
  const { importM3u } = useIptvMutations();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<M3uImportMode>('merge');
  const [preview, setPreview] = useState<M3uImportResult | null>(null);
  const [done, setDone] = useState<M3uImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setPreview(null);
    setDone(null);
    setError(null);
  }, [open]);

  const pick = (f: File | null) => {
    setError(null);
    setPreview(null);
    if (f && f.size > M3U_MAX_BYTES) {
      setFile(null);
      setError(`The playlist is larger than ${M3U_MAX_BYTES / 1024 / 1024} MB.`);
      return;
    }
    setFile(f);
  };

  const run = async (dryRun: boolean) => {
    if (!file) return;
    setError(null);
    try {
      const result = await importM3u.mutateAsync({ id: lineupId, file, mode, dryRun });
      if (dryRun) setPreview(result);
      else setDone(result);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const changes = preview ? preview.created + preview.updated + preview.removed : 0;

  return (
    <Dialog open={open} onClose={importM3u.isPending ? undefined : onClose} maxWidth="md" fullWidth>
      <DialogTitle>Import M3U playlist</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            Use the extended M3U playlist from your IPTV provider or headend. Channel numbers come from <code>tvg-chno</code>, guide ids from{' '}
            <code>tvg-id</code>, categories from <code>group-title</code>. Channels already in the lineup are matched by stream address, guide id or name and
            updated in place. Up to {LINEUP_MAX_CHANNELS.toLocaleString()} channels.
          </Typography>
          {error && <Alert severity="error">{error}</Alert>}
          {done ? (
            <Alert severity="success">{done.applied ? `Imported. ${summary(done)} TVs are reloading their channel list.` : 'The lineup already matches this playlist; nothing changed.'}</Alert>
          ) : (
            <>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
                <input
                  ref={input}
                  type="file"
                  accept=".m3u,.m3u8,audio/x-mpegurl,application/vnd.apple.mpegurl,text/plain"
                  hidden
                  onChange={(e) => { pick(e.target.files?.[0] ?? null); e.target.value = ''; }}
                  aria-label="Playlist file"
                />
                <Button variant="outlined" startIcon={<UploadFileOutlined />} onClick={() => input.current?.click()}>{file ? 'Choose another file' : 'Choose playlist'}</Button>
                <Typography variant="body2" noWrap sx={{ flex: 1 }}>{file ? `${file.name} (${Math.ceil(file.size / 1024)} KB)` : 'No file chosen'}</Typography>
              </Stack>
              <RadioGroup value={mode} onChange={(e) => { setMode(e.target.value as M3uImportMode); setPreview(null); }}>
                <FormControlLabel value="merge" control={<Radio />} label="Add and update channels; keep channels the playlist does not list" />
                <FormControlLabel value="replace" control={<Radio />} label="Make the lineup match the playlist; remove channels it does not list" />
              </RadioGroup>
            </>
          )}
          {preview && !done && (
            <Box>
              <Alert severity={changes ? 'info' : 'success'} sx={{ mb: preview.errors.length ? 1 : 0 }}>
                {changes ? summary(preview) : 'The lineup already matches this playlist.'}
                {preview.errors.length > 0 && ` ${plural(preview.errors.length, 'entry', 'entries')} will be skipped:`}
              </Alert>
              {preview.errors.length > 0 && <LineIssuesTable issues={preview.errors} />}
            </Box>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={importM3u.isPending}>{done ? 'Close' : 'Cancel'}</Button>
        {!done && (preview && changes ? (
          <Button variant="contained" onClick={() => void run(false)} loading={importM3u.isPending}>Import</Button>
        ) : (
          <Button variant="contained" onClick={() => void run(true)} disabled={!file || !!preview} loading={importM3u.isPending}>Check playlist</Button>
        ))}
      </DialogActions>
    </Dialog>
  );
}
