import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { APK_MAX_BYTES, type ApkUploadResult } from '@hle/shared';
import { ApkUploadFields, apkErrorMessage } from '../../components/ApkUploadFields';
import { useAppMutations } from '../../hooks/appQueries';
import { formatBytes } from '../../utils/format';

/**
 * Uploads an APK. The server reads its package and version: a new package becomes a new app, a
 * known one gets a new release. Hotels stay on their release until they are moved.
 */
export function UploadApkDialog({ open, onClose, expectedPackage }: { open: boolean; onClose: () => void; expectedPackage?: string }) {
  const { upload } = useAppMutations();
  const navigate = useNavigate();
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

  const submit = async () => {
    if (!file) return;
    setError(null);
    setProgress(0);
    try {
      setDone(await upload.mutateAsync({ file, notes: notes.trim(), onProgress: setProgress }));
    } catch (err) {
      setError(apkErrorMessage(err));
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
              <ApkUploadFields
                file={file}
                onFile={(f) => { setError(null); setFile(f); }}
                onError={setError}
                notes={notes}
                onNotes={setNotes}
                uploading={upload.isPending}
                progress={progress}
              />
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
