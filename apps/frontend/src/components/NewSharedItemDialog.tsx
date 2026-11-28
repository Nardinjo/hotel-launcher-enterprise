import { useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField } from '@mui/material';
import { errorMessage } from '../api/client';

export interface NewItemValues {
  name: string;
  description?: string;
  copyFromId?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  /** The "Start from" option for an empty item. */
  blankLabel: string;
  /** Existing items that can be copied. */
  copyable: { id: string; name: string }[];
  /** Creates the item; the dialog closes when it resolves. */
  onCreate: (values: NewItemValues) => Promise<unknown>;
  creating: boolean;
}

/** Name, description and "start from a copy of", for shared items such as themes and channel lineups. */
export function NewSharedItemDialog({ open, onClose, title, blankLabel, copyable, onCreate, creating }: Props) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [copyFrom, setCopyFrom] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await onCreate({ name: name.trim(), description: description.trim() || undefined, copyFromId: copyFrom || undefined });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <Dialog open={open} onClose={creating ? undefined : onClose} maxWidth="xs" fullWidth>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <DialogTitle>{title}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} required autoFocus slotProps={{ htmlInput: { maxLength: 120 } }} />
            <TextField label="Description" value={description} onChange={(e) => setDescription(e.target.value)} multiline minRows={2} slotProps={{ htmlInput: { maxLength: 500 } }} />
            <TextField select label="Start from" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
              <MenuItem value="">{blankLabel}</MenuItem>
              {copyable.map((t) => <MenuItem key={t.id} value={t.id}>A copy of {t.name}</MenuItem>)}
            </TextField>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={creating}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={!name.trim()} loading={creating}>Create</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
