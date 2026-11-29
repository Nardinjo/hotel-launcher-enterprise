import { useMemo } from 'react';
import { Box, ButtonBase, Stack, Tooltip, Typography } from '@mui/material';
import { alpha, useTheme, type Theme } from '@mui/material/styles';
import TvOutlined from '@mui/icons-material/TvOutlined';
import type { Room } from '@hle/shared';
import { ROOM_STATUS_LABEL } from './RoomFormDialog';

const byNumber = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Rooms grouped by floor, floors and rooms in natural order (2 before 10), rooms without a floor last. */
export function groupByFloor(rooms: Room[]): { floor: string; rooms: Room[] }[] {
  const groups = new Map<string, Room[]>();
  for (const r of rooms) {
    const list = groups.get(r.floor) ?? [];
    list.push(r);
    groups.set(r.floor, list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : byNumber.compare(a, b)))
    .map(([floor, list]) => ({ floor, rooms: list.sort((x, y) => byNumber.compare(x.number, y.number)) }));
}

function tvState(room: Room): { label: string; color: string } | null {
  if (!room.deviceCount) return null;
  if (room.onlineDeviceCount === room.deviceCount) return { label: room.deviceCount === 1 ? 'TV online' : `${room.deviceCount} TVs online`, color: 'success.main' };
  if (room.onlineDeviceCount === 0) return { label: room.deviceCount === 1 ? 'TV offline' : `${room.deviceCount} TVs offline`, color: 'text.disabled' };
  return { label: `${room.onlineDeviceCount} of ${room.deviceCount} TVs online`, color: 'warning.main' };
}

const statusColor = (theme: Theme, status: Room['status']) =>
  status === 'out_of_order' ? theme.palette.error.main : status === 'maintenance' ? theme.palette.warning.main : null;

function RoomTile({ room, onOpen }: { room: Room; onOpen: (room: Room) => void }) {
  const theme = useTheme();
  const tv = tvState(room);
  const accent = statusColor(theme, room.status);
  const guest = room.currentStay?.guestName;
  const occupancy = guest ?? (room.occupied ? 'Occupied' : 'Vacant');
  const label = [`Room ${room.number}`, occupancy, room.status !== 'available' ? ROOM_STATUS_LABEL[room.status] : null, tv?.label ?? 'No TV'].filter(Boolean).join(', ');

  return (
    <ButtonBase
      onClick={() => onOpen(room)}
      aria-label={label}
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'stretch',
        textAlign: 'left',
        p: 1.25,
        minHeight: 88,
        borderRadius: 1.5,
        border: 1,
        borderColor: accent ?? (room.occupied ? alpha(theme.palette.primary.main, 0.5) : 'divider'),
        borderLeftWidth: accent ? 4 : 1,
        bgcolor: room.occupied ? alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.16 : 0.07) : 'background.paper',
        transition: 'box-shadow 120ms, border-color 120ms',
        '&:hover, &.Mui-focusVisible': { borderColor: 'primary.main', boxShadow: `0 0 0 1px ${theme.palette.primary.main}` },
      }}
    >
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
        <Typography sx={{ fontWeight: 700, fontSize: 18, fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 }}>{room.number}</Typography>
        {tv && (
          <Tooltip title={tv.label}>
            <Box sx={{ display: 'flex', alignItems: 'center', color: tv.color }}>
              <TvOutlined sx={{ fontSize: 18 }} />
              {room.deviceCount > 1 && <Typography variant="caption" sx={{ ml: 0.25, fontWeight: 600 }}>{room.onlineDeviceCount}/{room.deviceCount}</Typography>}
            </Box>
          </Tooltip>
        )}
      </Stack>
      <Typography variant="body2" noWrap sx={{ mt: 0.5, color: guest || room.occupied ? 'text.primary' : 'text.secondary', fontWeight: guest ? 500 : 400 }}>
        {occupancy}
      </Typography>
      <Typography variant="caption" noWrap sx={{ color: accent ? (room.status === 'out_of_order' ? 'error.main' : 'warning.main') : 'text.secondary' }}>
        {room.status !== 'available' ? ROOM_STATUS_LABEL[room.status] : room.roomType || ' '}
      </Typography>
    </ButtonBase>
  );
}

function LegendSwatch({ label, sx }: { label: string; sx: object }) {
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
      <Box sx={{ width: 14, height: 14, borderRadius: 0.5, border: 1, ...sx }} />
      <Typography variant="caption" color="text.secondary">{label}</Typography>
    </Stack>
  );
}

export function RoomFloorMap({ rooms, onOpen }: { rooms: Room[]; onOpen: (room: Room) => void }) {
  const theme = useTheme();
  const floors = useMemo(() => groupByFloor(rooms), [rooms]);

  return (
    <Box sx={{ px: 2, pb: 2 }}>
      <Stack direction="row" spacing={2} useFlexGap sx={{ flexWrap: 'wrap', mb: 2 }}>
        <LegendSwatch label="Vacant" sx={{ borderColor: 'divider', bgcolor: 'background.paper' }} />
        <LegendSwatch label="Occupied" sx={{ borderColor: alpha(theme.palette.primary.main, 0.5), bgcolor: alpha(theme.palette.primary.main, 0.12) }} />
        <LegendSwatch label="Maintenance" sx={{ borderColor: 'warning.main', borderLeftWidth: 4 }} />
        <LegendSwatch label="Out of order" sx={{ borderColor: 'error.main', borderLeftWidth: 4 }} />
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          <TvOutlined sx={{ fontSize: 16, color: 'success.main' }} />
          <Typography variant="caption" color="text.secondary">TV online</Typography>
        </Stack>
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          <TvOutlined sx={{ fontSize: 16, color: 'text.disabled' }} />
          <Typography variant="caption" color="text.secondary">TV offline</Typography>
        </Stack>
      </Stack>
      <Stack spacing={3}>
        {floors.map(({ floor, rooms: list }) => {
          const occupied = list.filter((r) => r.occupied).length;
          return (
            <Box key={floor || 'none'} component="section" aria-label={floor ? `Floor ${floor}` : 'No floor'}>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>
                {floor ? `Floor ${floor}` : 'No floor set'}
                <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: 1 }}>
                  {list.length} {list.length === 1 ? 'room' : 'rooms'} · {occupied} occupied
                </Typography>
              </Typography>
              <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: 'repeat(auto-fill, minmax(128px, 1fr))' }}>
                {list.map((r) => <RoomTile key={r.id} room={r} onOpen={onOpen} />)}
              </Box>
            </Box>
          );
        })}
      </Stack>
    </Box>
  );
}
