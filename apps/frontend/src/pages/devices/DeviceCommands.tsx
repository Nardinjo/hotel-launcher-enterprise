import { useState } from 'react';
import { Alert, Box, Button, List, ListItem, ListItemText, Stack, Typography } from '@mui/material';
import { COMMAND_INFO, type CommandType, type Device } from '@hle/shared';
import { errorMessage } from '../../api/client';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { QueryState } from '../../components/QueryState';
import { CommandStatusChip } from '../../components/fleet/CommandStatusChip';
import { useAuth } from '../../context/AuthContext';
import { useCommandMutations, useDeviceCommands } from '../../hooks/commandQueries';
import { MANAGEMENT_MODE_LABEL, describeCommand, supportedBy } from '../../utils/commands';
import { formatRelative } from '../../utils/format';
import { SendCommandDialog } from '../commands/SendCommandDialog';

const QUICK: CommandType[] = ['reload_config', 'go_home', 'mute', 'unmute', 'screen_on', 'screen_off', 'reboot', 'allow_self_updates'];
/** Commands that interrupt the guest get a confirmation first. */
const CONFIRM: Partial<Record<CommandType, string>> = {
  screen_off: 'The TV screen turns off. A guest can turn it back on with the remote.',
  reboot: 'The TV restarts and is offline for about a minute. A guest watching will be interrupted.',
  allow_self_updates:
    "Someone must be at the TV. It shows 'Allow USB debugging?' for Hotel Launcher: tick 'Always allow' and press OK with the remote within 2 minutes. After that, launcher updates and apps from the web admin install on this TV by themselves.",
};
const HISTORY_SIZE = 10;

export function DeviceCommands({ device }: { device: Device }) {
  const { can } = useAuth();
  const canSend = can('devices.command');
  const history = useDeviceCommands(device.id, HISTORY_SIZE);
  const { send } = useCommandMutations();
  const [confirm, setConfirm] = useState<CommandType | null>(null);
  const [more, setMore] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const quick = async (type: CommandType) => {
    setResult(null);
    try {
      await send.mutateAsync({ type, target: { deviceIds: [device.id] } });
      setResult({ ok: true, text: `${COMMAND_INFO[type].label} sent. ${device.status === 'offline' ? 'The TV is offline; it gets the command when it reconnects within 15 minutes.' : 'The answer shows below.'}` });
    } catch (err) {
      setResult({ ok: false, text: errorMessage(err) });
    }
  };
  const unsupported = QUICK.filter((t) => supportedBy(t, device.managementMode) === false);

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="caption" color="text.secondary">Launcher control on this TV</Typography>
        <Typography variant="body2">{device.managementMode ? MANAGEMENT_MODE_LABEL[device.managementMode] : 'Not reported yet'}</Typography>
        {unsupported.length > 0 && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
            {unsupported.map((t) => COMMAND_INFO[t].label).join(' and ')} {unsupported.length === 1 ? 'is' : 'are'} not available: the launcher needs more control of this TV ({unsupported.some((t) => COMMAND_INFO[t].requires === 'device_admin') ? 'device admin for screen off, ' : ''}device owner for restarts). See TV provisioning in the docs (docs/tv-provisioning.md).
          </Typography>
        )}
      </Box>
      {canSend && (
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1.5 }}>Quick actions</Typography>
          {result && <Alert severity={result.ok ? 'success' : 'error'} onClose={() => setResult(null)} sx={{ mb: 1.5 }}>{result.text}</Alert>}
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 1 }}>
            {QUICK.map((t) => (
              <Button
                key={t}
                variant="outlined"
                size="small"
                color={t === 'reboot' ? 'error' : 'primary'}
                disabled={send.isPending || supportedBy(t, device.managementMode) === false}
                title={COMMAND_INFO[t].description}
                onClick={() => (CONFIRM[t] ? setConfirm(t) : void quick(t))}
              >
                {COMMAND_INFO[t].label}
              </Button>
            ))}
            <Button variant="contained" size="small" onClick={() => setMore(true)}>More…</Button>
          </Box>
        </Box>
      )}
      <Box>
        <Typography variant="subtitle2" sx={{ mb: 1 }}>Recent commands</Typography>
        <QueryState isLoading={history.isLoading} error={history.error} onRetry={() => void history.refetch()}>
          {history.data?.data.length === 0 && <Typography variant="body2" color="text.secondary">No commands sent to this TV yet.</Typography>}
          <List dense disablePadding>
            {history.data?.data.map((c) => (
              <ListItem key={c.id} disableGutters divider secondaryAction={<CommandStatusChip status={c.status} />} sx={{ pr: 14 }}>
                <ListItemText primary={describeCommand(c.type, c.payload)} secondary={[formatRelative(c.createdAt), c.message].filter(Boolean).join(' · ')} />
              </ListItem>
            ))}
          </List>
        </QueryState>
      </Box>
      {confirm && (
        <ConfirmDialog
          open
          title={`${COMMAND_INFO[confirm].label}?`}
          message={CONFIRM[confirm]!}
          confirmLabel={COMMAND_INFO[confirm].label}
          destructive={confirm === 'reboot'}
          onConfirm={() => quick(confirm)}
          onClose={() => setConfirm(null)}
        />
      )}
      <SendCommandDialog
        open={more}
        target={{ deviceIds: [device.id], label: device.name }}
        onClose={() => setMore(false)}
        onSent={(b) => setResult({ ok: true, text: `${describeCommand(b.type, b.payload)} sent.` })}
      />
    </Stack>
  );
}
