/**
 * Remote commands an admin can send to TVs. Standard commands need `devices.command`; privileged
 * ones (destructive) also need `devices.command.privileged`.
 */
export const COMMAND_TYPES = [
  'reload_config',
  'go_home',
  'set_volume',
  'mute',
  'unmute',
  'launch_app',
  'screen_off',
  'screen_on',
  'reboot',
  'clear_app_data',
  'allow_self_updates',
  'lan_scan',
  'lan_install',
] as const;
export type CommandType = (typeof COMMAND_TYPES)[number];

export interface CommandTypeInfo {
  label: string;
  description: string;
  privileged: boolean;
  /** The TV must be provisioned as device owner (or device admin for screen_off). */
  requires?: 'device_owner' | 'device_admin';
}

export const COMMAND_INFO: Record<CommandType, CommandTypeInfo> = {
  reload_config: { label: 'Reload settings', description: 'Fetch the hotel, room and guest settings again', privileged: false },
  go_home: { label: 'Go to home screen', description: 'Close the current app and show the hotel home screen', privileged: false },
  set_volume: { label: 'Set volume', description: 'Set the media volume to a percentage', privileged: false },
  mute: { label: 'Mute', description: 'Mute media sound', privileged: false },
  unmute: { label: 'Unmute', description: 'Restore media sound', privileged: false },
  launch_app: { label: 'Open app', description: 'Open an installed app by its package name', privileged: false },
  screen_off: { label: 'Screen off', description: 'Turn the screen off (standby)', privileged: false, requires: 'device_admin' },
  screen_on: { label: 'Screen on', description: 'Wake the screen', privileged: false },
  reboot: { label: 'Restart TV', description: 'Restart the TV. Guests watching will be interrupted', privileged: false, requires: 'device_owner' },
  clear_app_data: { label: 'Clear app data', description: "Erase an app's data and sign-ins, e.g. streaming accounts after check-out", privileged: true, requires: 'device_owner' },
  allow_self_updates: {
    label: 'Allow self-updates',
    description: "Once per TV: the TV asks to allow Hotel Launcher and someone presses OK on it. Then launcher updates and apps install by themselves. Needs Network debugging on",
    privileged: false,
  },
  lan_scan: { label: 'Find TVs on this network', description: "Look for other TVs with network debugging on, on this TV's network", privileged: false },
  lan_install: {
    label: 'Install Hotel Launcher on another TV',
    description: 'This TV installs or updates Hotel Launcher on a TV on its network; someone presses OK on that TV',
    privileged: false,
  },
};

export interface CommandPayloads {
  reload_config: Record<string, never>;
  go_home: Record<string, never>;
  set_volume: { level: number };
  mute: Record<string, never>;
  unmute: Record<string, never>;
  launch_app: { packageName: string };
  screen_off: Record<string, never>;
  screen_on: Record<string, never>;
  reboot: Record<string, never>;
  clear_app_data: { packageName: string };
  allow_self_updates: Record<string, never>;
  lan_scan: Record<string, never>;
  lan_install: { ip: string };
}

/** Android package names, e.g. com.netflix.ninja. */
export const ANDROID_PACKAGE_PATTERN = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;

export const COMMAND_STATUSES = ['queued', 'sent', 'succeeded', 'failed', 'expired', 'cancelled'] as const;
export type CommandStatus = (typeof COMMAND_STATUSES)[number];
/** Statuses after which a command will not change again. */
export const FINAL_COMMAND_STATUSES: readonly CommandStatus[] = ['succeeded', 'failed', 'expired', 'cancelled'];

export const COMMAND_TTL_DEFAULT_MINUTES = 15;
export const COMMAND_TTL_MAX_MINUTES = 24 * 60;
export const COMMAND_MAX_TARGETS = 5000;
/** How long the server waits for a TV to answer a command it delivered. */
export const COMMAND_ACK_TIMEOUT_SECONDS = 20;

export type CommandTarget =
  | { deviceIds: string[] }
  /** Every TV of a hotel, optionally only those with a tag. */
  | { hotelId: string; tag?: string; onlineOnly?: boolean };

export interface CreateCommandRequest {
  type: CommandType;
  payload?: Record<string, unknown>;
  target: CommandTarget;
  /** Offline TVs get the command when they reconnect within this many minutes. */
  ttlMinutes?: number;
}

export type CommandCounts = Record<CommandStatus, number>;

export interface CommandBatch {
  id: string;
  type: CommandType;
  payload: Record<string, unknown>;
  /** Human-readable target, e.g. "3 TVs" or "Harbour View · tag lobby". */
  targetLabel: string;
  hotelId: string | null;
  hotelName: string | null;
  total: number;
  counts: CommandCounts;
  createdBy: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface DeviceCommand {
  id: string;
  batchId: string;
  deviceId: string;
  deviceName: string | null;
  roomNumber: string | null;
  type: CommandType;
  payload: Record<string, unknown>;
  status: CommandStatus;
  message: string | null;
  createdAt: string;
  sentAt: string | null;
  completedAt: string | null;
  expiresAt: string;
}

/** What the server sends a TV. */
export interface CommandMessage {
  id: string;
  type: CommandType;
  payload: Record<string, unknown>;
}

/** What the TV answers. `code` explains failures, e.g. UNSUPPORTED or NOT_DEVICE_OWNER. */
export interface CommandResultMessage {
  status: 'succeeded' | 'failed';
  message?: string;
  code?: string;
}

/** How the launcher is provisioned, reported in heartbeats; decides which commands can work. */
export type ManagementMode = 'device_owner' | 'device_admin' | 'standard';
