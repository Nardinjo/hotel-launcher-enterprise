import { randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import type { AuditLogEntry, AuditOutcome, Paginated } from '@hle/shared';
import { logger } from '../config/logger.js';
import { toAuditLogEntry, type AuditLogRow } from '../models/audit-log.model.js';
import { AuditLogRepository, type AuditLogFilter, type AUDIT_SORT_COLUMNS } from '../repositories/audit-log.repository.js';
import { eventBus } from '../realtime/event-bus.js';
import { nowIso } from '../utils/time.js';
import type { RequestContext } from './request-context.js';

export interface AuditInput {
  action: string;
  outcome?: AuditOutcome;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  /** Overrides the actor from the context (e.g. a login attempt for a known user). */
  actorId?: string | null;
  actorEmail?: string | null;
}

export class AuditService {
  constructor(private readonly repo = new AuditLogRepository()) {}

  /**
   * Writes an audit entry. Pass the transaction of the change being audited so both commit
   * or roll back together; the realtime event fires only after commit.
   */
  async record(ctx: RequestContext, input: AuditInput, trx?: Knex.Transaction): Promise<AuditLogEntry> {
    const row: AuditLogRow = {
      id: randomUUID(),
      occurred_at: nowIso(),
      actor_id: input.actorId !== undefined ? input.actorId : ctx.actorId,
      actor_email: input.actorEmail !== undefined ? input.actorEmail : ctx.actorEmail,
      action: input.action,
      entity_type: input.entityType ?? null,
      entity_id: input.entityId ?? null,
      outcome: input.outcome ?? 'success',
      ip_address: ctx.ipAddress,
      user_agent: ctx.userAgent?.slice(0, 512) ?? null,
      request_id: ctx.requestId,
      // Work done through an API key names the key, so it can be told apart from the user's own.
      metadata: ctx.apiKey ? { ...(input.metadata ?? {}), apiKey: ctx.apiKey } : (input.metadata ?? null),
    };
    const repo = trx ? new AuditLogRepository(trx) : this.repo;
    await repo.insert(row);
    const entry = toAuditLogEntry(row);
    if (trx) {
      trx.executionPromise.then(() => eventBus.emit('audit.created', entry)).catch(() => undefined);
    } else {
      eventBus.emit('audit.created', entry);
    }
    return entry;
  }

  /** Records without throwing; for paths where the primary operation already failed. */
  async recordSafe(ctx: RequestContext, input: AuditInput): Promise<void> {
    try {
      await this.record(ctx, input);
    } catch (err) {
      logger.error({ err, action: input.action }, 'Failed to write audit log entry');
    }
  }

  list(filter: AuditLogFilter, page: { page: number; pageSize: number }, sort: keyof typeof AUDIT_SORT_COLUMNS, order: 'asc' | 'desc'): Promise<Paginated<AuditLogEntry>> {
    return this.repo.list(filter, page, sort, order, (rows) => rows.map(toAuditLogEntry));
  }

  async *export(filter: AuditLogFilter): AsyncGenerator<AuditLogEntry[]> {
    for await (const rows of this.repo.iterate(filter)) yield rows.map(toAuditLogEntry);
  }

  distinctActions(): Promise<string[]> {
    return this.repo.distinctActions();
  }
}

export const auditService = new AuditService();
