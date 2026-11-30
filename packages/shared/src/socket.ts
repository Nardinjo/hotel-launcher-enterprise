import type { AuditLogEntry } from './api.js';
import type { AssistAck, AssistConsentMessage, AssistEndMessage, AssistFrameEvent, AssistFrameMessage, AssistKey, AssistKeyMessage, AssistScreenshotAck, AssistScreenshotMessage, AssistSession, AssistStartMessage, AssistStateMessage } from './assist.js';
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
  /** TVs that changed in the last second or so, at most once a second. */
  deviceUpdates: (devices: Device[]) => void;
  alerts: (alert: Alert) => void;
  commandUpdate: (payload: { batchId: string; commandId: string; deviceId: string; hotelId: string | null; status: CommandStatus }) => void;
  /** To viewers of an assistance session. */
  'assist:session': (session: AssistSession) => void;
  'assist:frame': (frame: AssistFrameEvent) => void;
}

export interface AdminClientToServerEvents {
  'subscribe:audit': (ack: (result: { ok: boolean; error?: string }) => void) => void;
  'subscribe:fleet': (ack: (result: { ok: boolean; error?: string }) => void) => void;
  /** Watch an assistance session: its frames and changes. */
  'assist:join': (payload: { sessionId: string }, ack: (result: AssistAck) => void) => void;
  'assist:leave': (payload: { sessionId: string }) => void;
  'assist:key': (payload: { sessionId: string; key: AssistKey }, ack: (result: AssistAck) => void) => void;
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
  assistConsent: (payload: AssistConsentMessage) => void;
  assistState: (payload: AssistStateMessage) => void;
  assistFrame: (payload: AssistFrameMessage) => void;
  /** The guest or staff at the TV closed the session. */
  assistEnded: (payload: { sessionId: string }) => void;
}

export interface DeviceServerToClientEvents {
  registered: (payload: { deviceId: string; hotelId: string | null; roomId: string | null; heartbeatIntervalSeconds: number }) => void;
  /** The TV's hotel, room or name changed; it should fetch GET /device/config again. */
  configChanged: () => void;
  /** A remote command. The TV runs it and answers through the acknowledgement. */
  command: (message: CommandMessage, ack: (result: CommandResultMessage) => void) => void;
  assistStart: (message: AssistStartMessage, ack: (result: AssistAck) => void) => void;
  assistKey: (message: AssistKeyMessage, ack: (result: AssistAck) => void) => void;
  assistEnd: (message: AssistEndMessage) => void;
  /** Asks for the launcher's recent log lines. */
  assistLogs: (message: { sessionId: string }, ack: (result: AssistAck & { text?: string }) => void) => void;
  /** Asks for one picture of the screen, answered in the acknowledgement. */
  assistScreenshot: (message: AssistScreenshotMessage, ack: (result: AssistScreenshotAck) => void) => void;
}
