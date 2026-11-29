import { useEffect, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import type { LauncherBuild } from '@hle/shared';
import { ApkUploadFields, apkErrorMessage } from '../../components/ApkUploadFields';
import { useOtaMutations } from '../../hooks/otaQueries';
import { formatBytes } from '../../utils/format';

export function BuildUploadDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { uploadBuild } = useOtaMutations();
  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState('');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<LauncherBuild | null>(null);

  useEffect(() => {
    if (open) {
      setFile(null);
      setNotes('');
      setProgress(0);
      setError(null);
      setDone(null);
    }
  }, [open]);

  const submit = async () => {
    if (!file) return;
    setError(null);
    setProgress(0);
    try {
      setDone(await uploadBuild.mutateAsync({ file, notes: notes.trim(), onProgress: setProgress }));
    } catch (err) {
      setError(apkErrorMessage(err));
    }
  };

  return (
    <Dialog open={open} onClose={uploadBuild.isPending ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Upload launcher build</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {done ? (
            <Alert severity="success">
              Added launcher {done.versionName || done.versionCode} (code {done.versionCode}, {formatBytes(done.sizeBytes)}). Start a campaign to send it to TVs.
            </Alert>
          ) : (
            <>
              <Typography variant="body2" color="text.secondary">
                A release APK of Hotel Launcher signed with the same key as the installed one, with a higher version code. Android refuses updates
                signed with another key.
              </Typography>
              {error && <Alert severity="error">{error}</Alert>}
              <ApkUploadFields
                file={file}
                onFile={(f) => { setError(null); setFile(f); }}
                onError={setError}
                notes={notes}
                onNotes={setNotes}
                uploading={uploadBuild.isPending}
                progress={progress}
              />
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={uploadBuild.isPending}>{done ? 'Close' : 'Cancel'}</Button>
        {!done && <Button variant="contained" onClick={() => void submit()} disabled={!file} loading={uploadBuild.isPending}>Upload</Button>}
      </DialogActions>
    </Dialog>
  );
}
