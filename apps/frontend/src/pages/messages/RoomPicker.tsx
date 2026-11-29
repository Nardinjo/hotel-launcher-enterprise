import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Autocomplete, Box, Chip, TextField, Typography } from '@mui/material';
import { roomsApi } from '../../api/fleet';
import { useDebounce } from '../../hooks/useDebounce';

export interface PickedRoom {
  id: string;
  number: string;
}

/** Rooms of a hotel, searched on the server so large hotels work too. */
export function RoomPicker({ hotelId, value, onChange, error, helperText }: {
  hotelId: string;
  value: PickedRoom[];
  onChange: (rooms: PickedRoom[]) => void;
  error?: boolean;
  helperText?: string;
}) {
  const [input, setInput] = useState('');
  const search = useDebounce(input.trim());
  const rooms = useQuery({
    queryKey: ['rooms', hotelId, 'picker', search],
    queryFn: () => roomsApi.list(hotelId, { page: 1, pageSize: 50, sort: 'number', order: 'asc', search: search || undefined }),
    enabled: !!hotelId,
  });
  const options = rooms.data?.data ?? [];
  return (
    <Autocomplete
      multiple
      disableCloseOnSelect
      filterOptions={(o) => o}
      loading={rooms.isFetching}
      options={options.map((r) => ({ id: r.id, number: r.number }))}
      value={value}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      getOptionLabel={(r) => r.number}
      onChange={(_e, v) => onChange(v)}
      inputValue={input}
      onInputChange={(_e, v, reason) => { if (reason !== 'reset') setInput(v); }}
      renderOption={({ key, ...props }, option) => {
        const room = options.find((r) => r.id === option.id);
        return (
          <Box component="li" key={key} {...props} sx={{ display: 'flex', gap: 1.5 }}>
            <Typography sx={{ minWidth: 56, fontWeight: 500 }}>{option.number}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }} noWrap>
              {[room?.currentStay?.guestName ?? 'Vacant', room && !room.deviceCount ? 'no TV' : null].filter(Boolean).join(' · ')}
            </Typography>
          </Box>
        );
      }}
      renderValue={(v, getItemProps) => v.map((r, index) => <Chip size="small" label={r.number} {...getItemProps({ index })} key={r.id} />)}
      renderInput={(p) => <TextField {...p} label="Rooms" placeholder={value.length ? '' : 'Search by number or guest'} error={error} helperText={helperText} />}
    />
  );
}
