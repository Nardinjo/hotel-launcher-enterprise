import type { AuditLogEntry } from './api.js';
import type { CommandMessage, CommandResultMessage, CommandStatus, ManagementMode } from './commands.js';
import type { Alert, Device, DeviceMetrics, DeviceStatus } from './fleet.js';

/** Socket.IO namespaces. */
export const SOCKET_NAMESPACES = {
  admin: '/admin',
  device: '/device',
} as const;

/** Events emitted by the server to admin dashboard clients. */
export interface AdminServerToClientEvents {
  'audit:created': (entry: AuditLogEntry) => void;
  'session:revoked': (payload: { reason: string }) => void;
  deviceOnline: (payload: { deviceId: string; hotelId: string | null }) => void;
  deviceOffline: (payload: { deviceId: string; hotelId: string | null }) => void;
  deviceUpdate: (device: Device) => void;
  alerts: (alert: Alert) => void;
  commandUpdate: (payload: { batchId: string; commandId: string; deviceId: string; hotelId: string | null; status: CommandStatus }) => void;
}

export interface AdminClientToServerEvents {
  'subscribe:audit': (ack: (result: { ok: boolean; error?: string }) => void) => void;
  'subscribe:fleet': (ack: (result: { ok: boolean; error?: string }) => void) => void;
}

/** Heartbeat payload a TV emits every DEVICE_HEARTBEAT_INTERVAL_SECONDS. */
export interface DeviceHeartbeat {
  launcherVersion?: string;
  launcherVersionCode?: number;
  ipAddress?: string;
  managementMode?: ManagementMode;
  metrics: DeviceMetrics;
}

export const DEVICE_HEARTBEAT_INTERVAL_SECONDS = 30;
/** A TV that misses heartbeats for this long is considered offline even if its socket lingers. */
export const DEVICE_OFFLINE_AFTER_SECONDS = 120;

export interface DeviceClientToServerEvents {
  heartbeat: (payload: DeviceHeartbeat, ack?: (result: { ok: boolean; status?: DeviceStatus; error?: string }) => void) => void;
}

export interface DeviceServerToClientEvents {
  registered: (payload: { deviceId: string; hotelId: string | null; roomId: string | null; heartbeatIntervalSeconds: number }) => void;
  /** The TV's hotel, room or name changed; it should fetch GET /device/config again. */
  configChanged: () => void;
  /** A remote command. The TV runs it and answers through the acknowledgement. */
  command: (message: CommandMessage, ack: (result: CommandResultMessage) => void) => void;
}
