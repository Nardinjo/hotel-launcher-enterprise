import { COMMAND_INFO, type CommandBatch, type CommandStatus, type CommandType, type ManagementMode } from '@hle/shared';

export const COMMAND_STATUS_LABEL: Record<CommandStatus, string> = {
  queued: 'Waiting for TV',
  sent: 'Sent',
  succeeded: 'Done',
  failed: 'Failed',
  expired: 'Expired',
  cancelled: 'Cancelled',
};

export const COMMAND_STATUS_COLOR: Record<CommandStatus, 'default' | 'info' | 'success' | 'error' | 'warning'> = {
  queued: 'default',
  sent: 'info',
  succeeded: 'success',
  failed: 'error',
  expired: 'warning',
  cancelled: 'default',
};

export const MANAGEMENT_MODE_LABEL: Record<ManagementMode, string> = {
  device_owner: 'Device owner (full control)',
  device_admin: 'Device admin (screen lock only)',
  standard: 'Standard app (no device control)',
};

/** "Set volume to 30%", "Open app com.netflix.ninja" */
export function describeCommand(type: CommandType, payload: Record<string, unknown>): string {
  const label = COMMAND_INFO[type].label;
  if (type === 'set_volume') return `${label} to ${String(payload.level)}%`;
  if ((type === 'launch_app' || type === 'clear_app_data') && typeof payload.packageName === 'string') return `${label}: ${payload.packageName}`;
  return label;
}

/** Commands still waiting for an answer (queued or delivered). */
export const pendingCount = (b: Pick<CommandBatch, 'counts'>) => b.counts.queued + b.counts.sent;

/** Whether a TV in this mode can carry out the command; null when the mode isn't known yet. */
export function supportedBy(type: CommandType, mode: ManagementMode | null | undefined): boolean | null {
  const req = COMMAND_INFO[type].requires;
  if (!req) return true;
  if (!mode) return null;
  if (req === 'device_owner') return mode === 'device_owner';
  return mode !== 'standard';
}
