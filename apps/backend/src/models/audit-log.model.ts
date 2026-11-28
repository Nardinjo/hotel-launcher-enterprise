import type { AuditLogEntry, AuditOutcome } from '@hle/shared';
import { parseJson, toIsoRequired } from '../utils/time.js';

export interface AuditLogRow {
  id: string;
  occurred_at: string | Date;
  actor_id: string | null;
  actor_email: string | null;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  outcome: AuditOutcome;
  ip_address: string | null;
  user_agent: string | null;
  request_id: string | null;
  metadata: unknown;
}

export function toAuditLogEntry(row: AuditLogRow): AuditLogEntry {
  return {
    id: row.id,
    occurredAt: toIsoRequired(row.occurred_at),
    actorId: row.actor_id,
    actorEmail: row.actor_email,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    outcome: row.outcome,
    ipAddress: row.ip_address,
    userAgent: row.user_agent,
    requestId: row.request_id,
    metadata: parseJson<Record<string, unknown>>(row.metadata),
  };
}
