import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, Stack, TextField, Typography } from '@mui/material';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import { APK_MAX_BYTES, type ApkUploadResult } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { useAppMutations } from '../../hooks/appQueries';
import { formatBytes } from './appStatus';

/**
 * Uploads an APK. The server reads its package and version: a new package becomes a new app, a
 * known one gets a new release. Hotels stay on their release until they are moved.
 */
export function UploadApkDialog({ open, onClose, expectedPackage }: { open: boolean; onClose: () => void; expectedPackage?: string }) {
  const { upload } = useAppMutations();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState('');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<ApkUploadResult | null>(null);

  useEffect(() => {
    if (open) {
      setFile(null);
      setNotes('');
      setProgress(0);
      setError(null);
      setDone(null);
    }
  }, [open]);

  const pick = (f: File | undefined) => {
    if (input.current) input.current.value = '';
    setError(null);
    if (!f) return;
    if (!/\.apk$/i.test(f.name)) return setError('Choose an .apk file.');
    if (f.size > APK_MAX_BYTES) return setError(`The file is larger than ${formatBytes(APK_MAX_BYTES)}.`);
    setFile(f);
  };

  const submit = async () => {
    if (!file) return;
    setError(null);
    setProgress(0);
    try {
      setDone(await upload.mutateAsync({ file, notes: notes.trim(), onProgress: setProgress }));
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const otherPackage = done && expectedPackage && done.app.packageName !== expectedPackage;

  return (
    <Dialog open={open} onClose={upload.isPending ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Upload APK</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {done ? (
            <>
              <Alert severity={otherPackage ? 'warning' : 'success'}>
                {done.createdApp ? <>Added <strong>{done.app.label}</strong> to the catalog</> : <>Added a new version of <strong>{done.app.label}</strong></>}
                {' '}with version {done.release.versionName || done.release.versionCode} ({formatBytes(done.release.sizeBytes)}).
                {otherPackage && ` This APK is ${done.app.packageName}, a different app from the one you were looking at.`}
              </Alert>
              <Typography variant="body2" color="text.secondary">
                No TV installs it yet. Open the app's Hotels tab to choose which hotels get this version.
              </Typography>
            </>
          ) : (
            <>
              <Typography variant="body2" color="text.secondary">
                The app's name, package and version are read from the file. Uploading a newer version of an app already in the catalog adds it as a
                new version. Up to {formatBytes(APK_MAX_BYTES)}.
              </Typography>
              {error && <Alert severity="error">{error}</Alert>}
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
                <input ref={input} type="file" accept=".apk,application/vnd.android.package-archive" hidden onChange={(e) => pick(e.target.files?.[0])} aria-label="APK file" />
                <Button variant="outlined" startIcon={<UploadFileOutlined />} onClick={() => input.current?.click()} disabled={upload.isPending}>
                  {file ? 'Choose another file' : 'Choose APK'}
                </Button>
                <Typography variant="body2" noWrap sx={{ flex: 1 }}>{file ? `${file.name} (${formatBytes(file.size)})` : 'No file chosen'}</Typography>
              </Stack>
              <TextField label="Release notes" value={notes} onChange={(e) => setNotes(e.target.value)} multiline minRows={2} disabled={upload.isPending} slotProps={{ htmlInput: { maxLength: 500 } }} />
              {upload.isPending && (
                <Stack spacing={0.5}>
                  <LinearProgress variant={progress < 1 ? 'determinate' : 'indeterminate'} value={progress * 100} />
                  <Typography variant="caption" color="text.secondary">{progress < 1 ? `Uploading ${Math.round(progress * 100)}%` : 'Checking the APK…'}</Typography>
                </Stack>
              )}
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={upload.isPending}>{done ? 'Close' : 'Cancel'}</Button>
        {done ? (
          <Button variant="contained" onClick={() => { onClose(); void navigate(`/apps/${done.app.id}?tab=hotels`); }}>Choose hotels</Button>
        ) : (
          <Button variant="contained" onClick={() => void submit()} disabled={!file} loading={upload.isPending}>Upload</Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
