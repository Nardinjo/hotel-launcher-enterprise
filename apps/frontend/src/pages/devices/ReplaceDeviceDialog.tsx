import { useState } from 'react';
import { Alert, Autocomplete, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Stack, TextField } from '@mui/material';
import type { Device } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { useDeviceList, useDeviceMutations } from '../../hooks/fleetQueries';
import { useDebounce } from '../../hooks/useDebounce';
import { formatRelative } from '../../utils/format';

const describe = (d: Device) =>
  `${d.name}${d.roomNumber ? ` · room ${d.roomNumber}` : ' · no room'} · ${[d.manufacturer, d.model].filter(Boolean).join(' ') || d.hardwareId}`;

/** Swap a broken TV for a newly enrolled one in the same hotel. */
export function ReplaceDeviceDialog({ device, open, onClose, onReplaced }: { device: Device; open: boolean; onClose: () => void; onReplaced: (newId: string) => void }) {
  const { replace } = useDeviceMutations();
  const [search, setSearch] = useState('');
  const [choice, setChoice] = useState<Device | null>(null);
  const [error, setError] = useState<string | null>(null);
  const debounced = useDebounce(search);
  // Newest enrolments first: the replacement is usually the TV that was just set up.
  const list = useDeviceList({ page: 1, pageSize: 50, sort: 'lastSeenAt', order: 'desc', hotelId: device.hotelId ?? undefined, search: debounced || undefined }, open && !!device.hotelId);
  const options = (list.data?.data ?? []).filter((d) => d.id !== device.id);

  const close = () => { setChoice(null); setError(null); setSearch(''); onClose(); };
  const submit = async () => {
    if (!choice) return;
    setError(null);
    try {
      const result = await replace.mutateAsync({ id: device.id, replacementId: choice.id });
      close();
      onReplaced(result.id);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Dialog open={open} onClose={replace.isPending ? undefined : close} maxWidth="sm" fullWidth>
      <DialogTitle>Replace {device.name}</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <DialogContentText>
            Enrol the new TV to this hotel first, then pick it here. It takes over the name{device.roomNumber ? `, room ${device.roomNumber}` : ''} and tags, and {device.name} is removed so its credentials stop working.
          </DialogContentText>
          {error && <Alert severity="error">{error}</Alert>}
          <Autocomplete
            options={options}
            value={choice}
            onChange={(_e, v) => setChoice(v)}
            onInputChange={(_e, v, reason) => { if (reason === 'input') setSearch(v); }}
            filterOptions={(x) => x}
            isOptionEqualToValue={(a, b) => a.id === b.id}
            getOptionLabel={describe}
            renderOption={(props, d) => {
              const { key, ...rest } = props;
              return (
                <li key={key} {...rest}>
                  <Stack>
                    <span>{describe(d)}</span>
                    <span style={{ fontSize: 12, opacity: 0.7 }}>{d.lastSeenAt ? `Seen ${formatRelative(d.lastSeenAt)}` : `Enrolled ${formatRelative(d.registeredAt)}`}</span>
                  </Stack>
                </li>
              );
            }}
            loading={list.isFetching}
            noOptionsText="No other TVs in this hotel"
            renderInput={(p) => <TextField {...p} label="Replacement TV" autoFocus />}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={replace.isPending}>Cancel</Button>
        <Button variant="contained" color="error" disabled={!choice} loading={replace.isPending} onClick={() => void submit()}>Replace TV</Button>
      </DialogActions>
    </Dialog>
  );
}
