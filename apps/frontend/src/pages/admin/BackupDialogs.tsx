import { useEffect, useRef, useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, LinearProgress, Stack, TextField, Typography } from '@mui/material';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import { BACKUP_NOTE_MAX, BACKUP_UPLOAD_MAX_BYTES, type Backup } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { useBackupMutations } from '../../hooks/adminQueries';
import { formatBytes, formatDateTime } from '../../utils/format';

interface DialogProps {
  open: boolean;
  onClose: () => void;
}

const noteField = (note: string, setNote: (v: string) => void, disabled: boolean) => (
  <TextField label="Note" value={note} onChange={(e) => setNote(e.target.value)} disabled={disabled} fullWidth placeholder="e.g. Before adding the Rome hotels" slotProps={{ htmlInput: { maxLength: BACKUP_NOTE_MAX } }} />
);

/** Takes a backup of the whole database now. */
export function CreateBackupDialog({ open, onClose }: DialogProps) {
  const { create } = useBackupMutations();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setNote('');
      setError(null);
    }
  }, [open]);
  const run = async () => {
    setError(null);
    try {
      await create.mutateAsync(note.trim());
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <Dialog open={open} onClose={create.isPending ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Back up now</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <DialogContentText>Saves every hotel, room, TV, user, setting and the history in one file on the server. Uploaded files such as APKs, media and logos are not included; back up the uploads folder with the server.</DialogContentText>
          {noteField(note, setNote, create.isPending)}
          {create.isPending && <LinearProgress aria-label="Backing up" />}
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={create.isPending}>Cancel</Button>
        <Button variant="contained" onClick={() => void run()} loading={create.isPending}>Back up</Button>
      </DialogActions>
    </Dialog>
  );
}

/** Adds a backup file made by this or another server, so it can be restored. */
export function UploadBackupDialog({ open, onClose }: DialogProps) {
  const { upload } = useBackupMutations();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) {
      setFile(null);
      setNote('');
      setError(null);
    }
  }, [open]);
  const pick = (f: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!f) return;
    setError(null);
    if (!/\.gz$/i.test(f.name)) return setError('Choose a backup file (.json.gz) made by the platform.');
    if (f.size > BACKUP_UPLOAD_MAX_BYTES) return setError(`The file is larger than ${formatBytes(BACKUP_UPLOAD_MAX_BYTES)}.`);
    setFile(f);
  };
  const run = async () => {
    if (!file) return;
    setError(null);
    try {
      await upload.mutateAsync({ file, note: note.trim() });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <Dialog open={open} onClose={upload.isPending ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Upload a backup</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <DialogContentText>The file is checked and added to the list. Nothing changes until you restore it.</DialogContentText>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
            <input ref={input} type="file" accept=".gz,application/gzip" hidden onChange={(e) => pick(e.target.files?.[0])} aria-label="Backup file" />
            <Button variant="outlined" startIcon={<UploadFileOutlined />} onClick={() => input.current?.click()} disabled={upload.isPending}>{file ? 'Choose another file' : 'Choose file'}</Button>
            <Typography variant="body2" noWrap sx={{ flex: 1 }}>{file ? `${file.name} (${formatBytes(file.size)})` : 'No file chosen'}</Typography>
          </Stack>
          {noteField(note, setNote, upload.isPending)}
          {upload.isPending && <LinearProgress aria-label="Uploading" />}
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={upload.isPending}>Cancel</Button>
        <Button variant="contained" onClick={() => void run()} disabled={!file} loading={upload.isPending}>Upload</Button>
      </DialogActions>
    </Dialog>
  );
}

const CONFIRM_WORD = 'RESTORE';

/** Replaces the whole database with a backup, after typing a confirmation word. */
export function RestoreDialog({ backup, onClose }: { backup: Backup | null; onClose: () => void }) {
  const { restore } = useBackupMutations();
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ restored: Backup; safety: Backup } | null>(null);
  useEffect(() => {
    if (backup) {
      setTyped('');
      setError(null);
      setDone(null);
    }
  }, [backup]);
  const run = async () => {
    if (!backup) return;
    setError(null);
    try {
      setDone(await restore.mutateAsync(backup.id));
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <Dialog open={!!backup} onClose={restore.isPending ? undefined : onClose} maxWidth="sm" fullWidth>
      {done ? (
        <>
          <DialogTitle>Database restored</DialogTitle>
          <DialogContent>
            <Stack spacing={2}>
              <Alert severity="success">The database is back to {formatDateTime(done.restored.createdAt)}.</Alert>
              <DialogContentText>
                What was there before is saved as "{done.safety.fileName}", so this restore can be undone by restoring that backup. If your account or sign-in did not exist at the time of the backup, you will be signed out.
              </DialogContentText>
            </Stack>
          </DialogContent>
          <DialogActions><Button variant="contained" onClick={onClose}>Done</Button></DialogActions>
        </>
      ) : (
        <>
          <DialogTitle>Restore this backup?</DialogTitle>
          <DialogContent>
            <Stack spacing={2}>
              <Alert severity="warning">
                Everything in the database is replaced with the backup from {backup ? formatDateTime(backup.createdAt) : ''}: hotels, rooms, TVs, users, settings and history. Changes made since then are lost. TVs keep working and pick up the restored set-up.
              </Alert>
              <DialogContentText>A backup of the current database is taken first. Users who did not exist at the time of the backup are signed out, which may include you.</DialogContentText>
              <TextField label={`Type ${CONFIRM_WORD} to confirm`} value={typed} onChange={(e) => setTyped(e.target.value)} disabled={restore.isPending} autoComplete="off" fullWidth />
              {restore.isPending && <LinearProgress aria-label="Restoring" />}
              {error && <Alert severity="error">{error}</Alert>}
            </Stack>
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose} disabled={restore.isPending}>Cancel</Button>
            <Button variant="contained" color="error" onClick={() => void run()} disabled={typed.trim().toUpperCase() !== CONFIRM_WORD} loading={restore.isPending}>Restore database</Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  );
}
