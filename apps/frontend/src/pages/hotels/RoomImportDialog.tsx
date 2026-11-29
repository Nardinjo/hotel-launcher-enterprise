import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Radio,
  RadioGroup,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import { ROOM_IMPORT_MAX_ROWS, type RoomImportResult } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { useRoomMutations } from '../../hooks/fleetQueries';

const TEMPLATE = 'number,floor,room_type,status,occupied,notes\r\n101,1,Deluxe double,available,no,\r\n102,1,Sea view suite,maintenance,no,AC service\r\n';

function downloadTemplate() {
  const url = URL.createObjectURL(new Blob(['﻿' + TEMPLATE], { type: 'text/csv' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'rooms-template.csv' });
  a.click();
  URL.revokeObjectURL(url);
}

/** Two steps: check the file (dry run, shows what would change and every problem), then import. */
export function RoomImportDialog({ hotelId, open, onClose }: { hotelId: string; open: boolean; onClose: () => void }) {
  const { importCsv } = useRoomMutations(hotelId);
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<'upsert' | 'create'>('upsert');
  const [preview, setPreview] = useState<RoomImportResult | null>(null);
  const [done, setDone] = useState<RoomImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setFile(null);
      setPreview(null);
      setDone(null);
      setError(null);
    }
  }, [open]);

  const run = async (dryRun: boolean) => {
    if (!file) return;
    setError(null);
    try {
      const result = await importCsv.mutateAsync({ file, mode, dryRun });
      if (dryRun || !result.applied) setPreview(result);
      else setDone(result);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const pick = (f: File | null) => {
    setFile(f);
    setPreview(null);
    setDone(null);
  };

  const canApply = preview && preview.errors.length === 0 && preview.created + preview.updated > 0;

  return (
    <Dialog open={open} onClose={importCsv.isPending ? undefined : onClose} maxWidth="md" fullWidth>
      <DialogTitle>Import rooms from CSV</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            Columns: <code>number</code> (required), <code>floor</code>, <code>room_type</code>, <code>status</code> (available, maintenance,
            out_of_order), <code>occupied</code> (yes or no), <code>notes</code>. Up to {ROOM_IMPORT_MAX_ROWS.toLocaleString()} rooms. Blank cells keep the
            current value. Nothing is saved if any row has a problem.{' '}
            <Button size="small" onClick={downloadTemplate} sx={{ textTransform: 'none', p: 0, minWidth: 0, verticalAlign: 'baseline' }}>
              Download a template
            </Button>
          </Typography>
          {error && <Alert severity="error">{error}</Alert>}
          {done ? (
            <Alert severity="success">
              Imported {done.rows} rows: {done.created} rooms added, {done.updated} updated, {done.unchanged} unchanged.
            </Alert>
          ) : (
            <>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
                <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={(e) => pick(e.target.files?.[0] ?? null)} aria-label="CSV file" />
                <Button variant="outlined" startIcon={<UploadFileOutlined />} onClick={() => input.current?.click()}>
                  {file ? 'Choose another file' : 'Choose CSV file'}
                </Button>
                <Typography variant="body2" noWrap sx={{ flex: 1 }}>{file ? `${file.name} (${Math.ceil(file.size / 1024)} KB)` : 'No file chosen'}</Typography>
              </Stack>
              <RadioGroup row value={mode} onChange={(e) => { setMode(e.target.value as typeof mode); setPreview(null); }}>
                <FormControlLabel value="upsert" control={<Radio />} label="Add new rooms and update existing ones" />
                <FormControlLabel value="create" control={<Radio />} label="Only add new rooms" />
              </RadioGroup>
            </>
          )}
          {preview && !done && (
            preview.errors.length ? (
              <Box>
                <Alert severity="error" sx={{ mb: 1 }}>
                  {preview.errors.length} problem{preview.errors.length === 1 ? '' : 's'} found in {preview.rows} rows. Fix the file and check it again.
                </Alert>
                <Box sx={{ maxHeight: 280, overflowY: 'auto' }}>
                  <Table size="small" stickyHeader>
                    <TableHead>
                      <TableRow>
                        <TableCell sx={{ width: 80 }}>Line</TableCell>
                        <TableCell>Problem</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {preview.errors.map((e, i) => (
                        <TableRow key={i}>
                          <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>{e.line}</TableCell>
                          <TableCell>{e.message}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Box>
              </Box>
            ) : (
              <Alert severity={canApply ? 'info' : 'success'}>
                {preview.rows} rows checked: {preview.created} rooms will be added, {preview.updated} updated, {preview.unchanged} unchanged.
              </Alert>
            )
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={importCsv.isPending}>{done ? 'Close' : 'Cancel'}</Button>
        {!done && (
          canApply ? (
            <Button variant="contained" onClick={() => void run(false)} loading={importCsv.isPending}>
              Import {preview.created + preview.updated} rooms
            </Button>
          ) : (
            <Button variant="contained" onClick={() => void run(true)} disabled={!file} loading={importCsv.isPending}>Check file</Button>
          )
        )}
      </DialogActions>
    </Dialog>
  );
}
