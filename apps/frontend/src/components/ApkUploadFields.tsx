import { useRef } from 'react';
import { Button, LinearProgress, Stack, TextField, Typography } from '@mui/material';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import { APK_MAX_BYTES } from '@hle/shared';
import { formatBytes } from '../utils/format';
import { errorMessage, toApiError } from '../api/client';

interface Props {
  file: File | null;
  onFile: (file: File) => void;
  onError: (message: string) => void;
  notes: string;
  onNotes: (notes: string) => void;
  uploading: boolean;
  /** Upload progress, 0 to 1; at 1 the server is checking the file. */
  progress: number;
}

/** An upload error, without the generic prefix when the server only objects to the file itself. */
export function apkErrorMessage(err: unknown): string {
  const details = toApiError(err).details;
  if (details?.length && details.every((d) => d.path === 'apk')) return details.map((d) => d.message).join(' ');
  return errorMessage(err);
}

/** File chooser, release notes and upload progress for an APK (apps and launcher builds). */
export function ApkUploadFields({ file, onFile, onError, notes, onNotes, uploading, progress }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const pick = (f: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!f) return;
    if (!/\.apk$/i.test(f.name)) return onError('Choose an .apk file.');
    if (f.size > APK_MAX_BYTES) return onError(`The file is larger than ${formatBytes(APK_MAX_BYTES)}.`);
    onFile(f);
  };
  return (
    <>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
        <input ref={input} type="file" accept=".apk,application/vnd.android.package-archive" hidden onChange={(e) => pick(e.target.files?.[0])} aria-label="APK file" />
        <Button variant="outlined" startIcon={<UploadFileOutlined />} onClick={() => input.current?.click()} disabled={uploading}>
          {file ? 'Choose another file' : 'Choose APK'}
        </Button>
        <Typography variant="body2" noWrap sx={{ flex: 1 }}>{file ? `${file.name} (${formatBytes(file.size)})` : 'No file chosen'}</Typography>
      </Stack>
      <TextField label="Release notes" value={notes} onChange={(e) => onNotes(e.target.value)} multiline minRows={2} disabled={uploading} slotProps={{ htmlInput: { maxLength: 500 } }} />
      {uploading && (
        <Stack spacing={0.5}>
          <LinearProgress variant={progress < 1 ? 'determinate' : 'indeterminate'} value={progress * 100} />
          <Typography variant="caption" color="text.secondary">{progress < 1 ? `Uploading ${Math.round(progress * 100)}%` : 'Checking the APK…'}</Typography>
        </Stack>
      )}
    </>
  );
}
