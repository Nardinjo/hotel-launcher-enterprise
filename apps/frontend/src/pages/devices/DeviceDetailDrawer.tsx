import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Chip,
  Divider,
  Drawer,
  IconButton,
  LinearProgress,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import SupportAgentOutlined from '@mui/icons-material/SupportAgentOutlined';
import type { Device, DeviceMetrics } from '@hle/shared';
import { ALERT_RULE_DEFAULTS } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { DeviceStatusChip } from '../../components/fleet/DeviceStatusChip';
import { useAuth } from '../../context/AuthContext';
import { useAssistMutations } from '../../hooks/assistQueries';
import { useDevice, useDeviceFacets, useDeviceMutations, useRoomList } from '../../hooks/fleetQueries';
import { useDebounce } from '../../hooks/useDebounce';
import { formatDateTime, formatRelative } from '../../utils/format';
import { DeviceCommands } from './DeviceCommands';
import { DeviceHealthHistory } from './DeviceHealthHistory';
import { InstallBuildBox } from './InstallBuildBox';
import { NearbyTvs } from './NearbyTvs';
import { ReplaceDeviceDialog } from './ReplaceDeviceDialog';
import { ScreenshotButton } from './ScreenshotButton';
import { TagInput, isValidTag } from './TagInput';

function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function Meter({ label, used, total, unit, warnAt }: { label: string; used?: number; total?: number; unit: string; warnAt?: number }) {
  if (used === undefined || !total) return null;
  const pct = Math.min(100, (used / total) * 100);
  const warn = warnAt !== undefined && pct >= warnAt;
  return (
    <Box>
      <Stack direction="row" sx={{ justifyContent: 'space-between', mb: 0.5 }}>
        <Typography variant="body2">{label}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
          {Math.round(used).toLocaleString()} / {Math.round(total).toLocaleString()} {unit} ({Math.round(pct)}%)
        </Typography>
      </Stack>
      <LinearProgress variant="determinate" value={pct} color={warn ? 'warning' : 'primary'} sx={{ height: 6, borderRadius: 3 }} aria-label={label} />
    </Box>
  );
}

function MetricsPanel({ m }: { m: DeviceMetrics }) {
  const rows: [string, string][] = [];
  if (m.cpuPercent !== undefined) rows.push(['CPU', `${Math.round(m.cpuPercent)}%`]);
  if (m.temperatureC !== undefined) rows.push(['Temperature', `${m.temperatureC.toFixed(1)} °C${m.temperatureC >= ALERT_RULE_DEFAULTS.device_high_temperature.threshold ? ' (high)' : ''}`]);
  if (m.uptimeSeconds !== undefined) rows.push(['Uptime', formatUptime(m.uptimeSeconds)]);
  if (m.networkType) rows.push(['Network', m.networkType === 'wifi' && m.wifiRssi !== undefined ? `Wi-Fi (${m.wifiRssi} dBm)` : m.networkType === 'ethernet' ? 'Ethernet' : m.networkType === 'wifi' ? 'Wi-Fi' : 'Other']);
  if (m.foregroundApp) rows.push(['Foreground app', m.foregroundApp]);
  return (
    <Stack spacing={2}>
      <Meter label="Memory" used={m.memoryUsedMb} total={m.memoryTotalMb} unit="MB" warnAt={100 - ALERT_RULE_DEFAULTS.device_low_memory.threshold} />
      <Meter label="Storage" used={m.storageUsedMb} total={m.storageTotalMb} unit="MB" warnAt={100 - ALERT_RULE_DEFAULTS.device_low_storage.threshold} />
      <InfoList rows={rows} />
    </Stack>
  );
}

function InfoList({ rows }: { rows: [string, string][] }) {
  return (
    <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 2, rowGap: 1, m: 0 }}>
      {rows.map(([k, v]) => (
        <Box key={k} sx={{ display: 'contents' }}>
          <Typography component="dt" variant="body2" color="text.secondary">{k}</Typography>
          <Typography component="dd" variant="body2" sx={{ m: 0, wordBreak: 'break-word' }}>{v || '—'}</Typography>
        </Box>
      ))}
    </Box>
  );
}

/** Starts (or rejoins) a remote assistance session and opens it. */
function AssistButton({ device }: { device: Device }) {
  const navigate = useNavigate();
  const { start } = useAssistMutations();
  const [error, setError] = useState<string | null>(null);
  const online = device.status !== 'offline';
  const begin = async () => {
    setError(null);
    try {
      const session = await start.mutateAsync(device.id);
      navigate(`/assist/${session.id}`);
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <Box>
      <Button variant="outlined" startIcon={<SupportAgentOutlined />} onClick={() => void begin()} loading={start.isPending} disabled={!online}>
        Remote assistance
      </Button>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
        {online ? 'See the screen and use the remote. A checked-in guest is asked first, once per stay.' : 'Available when the TV is online.'}
      </Typography>
      {error && <Alert severity="error" sx={{ mt: 1 }}>{error}</Alert>}
    </Box>
  );
}

interface RoomOption { id: string; number: string; floor: string }
const currentRoom = (d: Device): RoomOption | null => (d.roomId ? { id: d.roomId, number: d.roomNumber ?? '', floor: '' } : null);

function EditForm({ device, onDone }: { device: Device; onDone: () => void }) {
  const { update } = useDeviceMutations();
  const [name, setName] = useState(device.name);
  const [room, setRoom] = useState<RoomOption | null>(currentRoom(device));
  const [roomSearch, setRoomSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const debounced = useDebounce(roomSearch);
  const rooms = useRoomList(device.hotelId ?? '', { page: 1, pageSize: 50, sort: 'number', order: 'asc', search: debounced || undefined }, !!device.hotelId);
  const options: RoomOption[] = rooms.data?.data.map((r) => ({ id: r.id, number: r.number, floor: r.floor })) ?? [];

  useEffect(() => {
    setName(device.name);
    setRoom(currentRoom(device));
  }, [device]);

  const roomId = room?.id ?? null;
  const dirty = name.trim() !== device.name || roomId !== device.roomId;
  const save = async () => {
    setError(null);
    try {
      await update.mutateAsync({ id: device.id, body: { name: name.trim(), roomId } });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Stack spacing={2}>
      {error && <Alert severity="error">{error}</Alert>}
      <TextField label="Display name" value={name} onChange={(e) => setName(e.target.value)} slotProps={{ htmlInput: { maxLength: 120 } }} />
      <Autocomplete
        options={options}
        value={room}
        onChange={(_e, v) => setRoom(v)}
        onInputChange={(_e, v, reason) => { if (reason === 'input') setRoomSearch(v); }}
        filterOptions={(x) => x}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        getOptionLabel={(r) => `Room ${r.number}${r.floor ? ` · floor ${r.floor}` : ''}`}
        loading={rooms.isFetching}
        disabled={!device.hotelId}
        noOptionsText="No matching rooms"
        renderInput={(p) => <TextField {...p} label="Room" helperText={device.hotelId ? 'Type to search. Clear to unassign.' : 'The TV is not linked to a hotel'} />}
      />
      <Box>
        <Button variant="contained" onClick={save} disabled={!dirty || !name.trim()} loading={update.isPending}>Save changes</Button>
      </Box>
    </Stack>
  );
}

function TagsForm({ device }: { device: Device }) {
  const { setTags } = useDeviceMutations();
  const facets = useDeviceFacets(device.hotelId ?? undefined);
  const [tags, setTagsValue] = useState(device.tags);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setTagsValue(device.tags), [device.tags]);
  const dirty = [...tags].sort().join(',') !== [...device.tags].sort().join(',');
  const save = async () => {
    setError(null);
    try {
      await setTags.mutateAsync({ id: device.id, tags });
    } catch (err) {
      setError(errorMessage(err));
    }
  };
  return (
    <Stack spacing={1.5}>
      {error && <Alert severity="error">{error}</Alert>}
      <TagInput value={tags} onChange={setTagsValue} options={facets.data?.tags.map((t) => t.value) ?? []} />
      <Box>
        <Button variant="outlined" onClick={() => void save()} disabled={!dirty || !tags.every(isValidTag)} loading={setTags.isPending}>Save tags</Button>
      </Box>
    </Stack>
  );
}

type DrawerTab = 'overview' | 'history' | 'commands' | 'nearby';

export function DeviceDetailDrawer({ deviceId, onClose, onSelect }: { deviceId: string | null; onClose: () => void; onSelect?: (id: string) => void }) {
  const { can } = useAuth();
  const query = useDevice(deviceId);
  const { remove } = useDeviceMutations();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [tab, setTab] = useState<DrawerTab>('overview');
  useEffect(() => setTab('overview'), [deviceId]);
  const d = query.data;

  return (
    <Drawer anchor="right" open={!!deviceId} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 520 } } } }}>
      <Stack direction="row" sx={{ alignItems: 'center', px: 2, py: 1.5 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="h6" noWrap>{d?.name ?? 'TV'}</Typography>
          {d && d.tags.length > 0 && (
            <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: 'wrap', mt: 0.5 }}>
              {d.tags.map((t) => <Chip key={t} size="small" variant="outlined" label={t} />)}
            </Stack>
          )}
        </Box>
        <IconButton onClick={onClose} aria-label="Close"><CloseIcon /></IconButton>
      </Stack>
      <Tabs value={tab} onChange={(_e, v: DrawerTab) => setTab(v)} sx={{ px: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Tab value="overview" label="Overview" />
        <Tab value="history" label="Health history" />
        <Tab value="commands" label="Commands" />
        <Tab value="nearby" label="Other TVs" />
      </Tabs>
      <Box sx={{ p: 2, overflowY: 'auto' }}>
        {tab === 'history' && deviceId && <DeviceHealthHistory deviceId={deviceId} />}
        <QueryState isLoading={query.isLoading} error={query.error} onRetry={() => void query.refetch()}>
          {d && tab === 'commands' && <DeviceCommands device={d} />}
          {d && tab === 'nearby' && <NearbyTvs device={d} />}
          {d && tab === 'overview' && (
            <Stack spacing={3}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <DeviceStatusChip status={d.status} />
                <Typography variant="body2" color="text.secondary">
                  {d.lastSeenAt ? `Last seen ${formatRelative(d.lastSeenAt)}` : 'Never connected'}
                </Typography>
              </Stack>
              {can('remote.assist') && <ScreenshotButton device={d} />}
              {can('remote.assist') && <AssistButton device={d} />}
              <Box>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>Live health</Typography>
                {d.metrics ? <MetricsPanel m={d.metrics} /> : <Typography variant="body2" color="text.secondary">No heartbeat received yet.</Typography>}
              </Box>
              <Box>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>Device</Typography>
                <InfoList
                  rows={[
                    ['Hotel', d.hotelName ?? 'Unassigned'],
                    ['Room', d.roomNumber ? `Room ${d.roomNumber}` : 'Not assigned'],
                    ['Model', [d.manufacturer, d.model].filter(Boolean).join(' ')],
                    ['Android', d.androidVersion ? `${d.androidVersion} (SDK ${d.sdkInt})` : ''],
                    ['Launcher', d.launcherVersion],
                    ['IP address', d.ipAddress],
                    ['MAC address', d.macAddress],
                    ['Serial', d.serial],
                    ['Hardware ID', d.hardwareId],
                    ['Enrolled', formatDateTime(d.registeredAt)],
                  ]}
                />
              </Box>
              {can('ota.manage') && can('ota.read') && <InstallBuildBox device={d} />}
              {can('devices.update') && (
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 1.5 }}>Settings</Typography>
                  <EditForm device={d} onDone={() => void query.refetch()} />
                </Box>
              )}
              {can('devices.update') && (
                <Box>
                  <Typography variant="subtitle2" sx={{ mb: 1.5 }}>Tags</Typography>
                  <TagsForm device={d} />
                </Box>
              )}
              {can('devices.delete') && (
                <Box>
                  <Divider sx={{ mb: 2 }} />
                  <Stack direction="row" spacing={1}>
                    {can('devices.update') && d.hotelId && <Button variant="outlined" onClick={() => setReplacing(true)}>Replace with a new TV</Button>}
                    <Button color="error" variant="outlined" onClick={() => setConfirmDelete(true)}>Remove TV</Button>
                  </Stack>
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                    Replacing moves this TV's name, room and tags to a newly enrolled TV. Removing disconnects it; it has to be enrolled again with a new code.
                  </Typography>
                </Box>
              )}
            </Stack>
          )}
        </QueryState>
      </Box>
      {d && (
        <ConfirmDialog
          open={confirmDelete}
          title="Remove this TV?"
          message={`${d.name} will be disconnected and removed from the fleet.`}
          confirmLabel="Remove"
          destructive
          onConfirm={async () => { await remove.mutateAsync(d.id); onClose(); }}
          onClose={() => setConfirmDelete(false)}
        />
      )}
      {d && (
        <ReplaceDeviceDialog
          device={d}
          open={replacing}
          onClose={() => setReplacing(false)}
          onReplaced={(id) => (onSelect ? onSelect(id) : onClose())}
        />
      )}
    </Drawer>
  );
}
