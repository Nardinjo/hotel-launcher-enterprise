import type { AuditLogEntry } from './api.js';

/** Socket.IO namespaces. */
export const SOCKET_NAMESPACES = {
  admin: '/admin',
  device: '/device',
} as const;

/** Events emitted by the server to admin dashboard clients. */
export interface AdminServerToClientEvents {
  'audit:created': (entry: AuditLogEntry) => void;
  'session:revoked': (payload: { reason: string }) => void;
}

export interface AdminClientToServerEvents {
  'subscribe:audit': (ack: (result: { ok: boolean; error?: string }) => void) => void;
}
