import { db, type DbOrTrx } from '../database/knex.js';
import type { AuditLogRow } from '../models/audit-log.model.js';
import { paginate, whereILike, type PageRequest } from '../utils/pagination.js';

export interface AuditLogFilter {
  search?: string;
  actorId?: string;
  action?: string;
  entityType?: string;
  entityId?: string;
  outcome?: 'success' | 'failure';
  from?: string;
  to?: string;
}

export const AUDIT_SORT_COLUMNS = {
  occurredAt: 'occurred_at',
  action: 'action',
  actorEmail: 'actor_email',
  outcome: 'outcome',
} as const;

export class AuditLogRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  async insert(row: AuditLogRow): Promise<void> {
    await this.conn('audit_logs').insert({ ...row, metadata: row.metadata === null ? null : JSON.stringify(row.metadata) });
  }

  private filtered(filter: AuditLogFilter) {
    const q = this.conn('audit_logs').select('*');
    if (filter.actorId) q.where('actor_id', filter.actorId);
    if (filter.action) q.where('action', filter.action);
    if (filter.entityType) q.where('entity_type', filter.entityType);
    if (filter.entityId) q.where('entity_id', filter.entityId);
    if (filter.outcome) q.where('outcome', filter.outcome);
    if (filter.from) q.where('occurred_at', '>=', filter.from);
    if (filter.to) q.where('occurred_at', '<=', filter.to);
    if (filter.search) {
      const term = filter.search;
      q.where((w) => {
        whereILike(w, 'action', term);
        whereILike(w, 'actor_email', term);
        whereILike(w, 'entity_id', term);
        whereILike(w, 'ip_address', term);
      });
    }
    return q;
  }

  list<Out>(filter: AuditLogFilter, page: PageRequest, sort: keyof typeof AUDIT_SORT_COLUMNS, order: 'asc' | 'desc', map: (rows: AuditLogRow[]) => Out[]) {
    return paginate<AuditLogRow, Out>(this.filtered(filter), page, [{ column: AUDIT_SORT_COLUMNS[sort], order }, { column: 'id', order }], map);
  }

  /** Streams matching rows in id-stable batches for exports without loading everything in memory. */
  async *iterate(filter: AuditLogFilter, batchSize = 1000, limit = 100_000): AsyncGenerator<AuditLogRow[]> {
    let offset = 0;
    while (offset < limit) {
      const rows = (await this.filtered(filter)
        .orderBy([{ column: 'occurred_at', order: 'desc' }, { column: 'id', order: 'desc' }])
        .limit(Math.min(batchSize, limit - offset))
        .offset(offset)) as AuditLogRow[];
      if (!rows.length) return;
      yield rows;
      offset += rows.length;
      if (rows.length < batchSize) return;
    }
  }

  async distinctActions(): Promise<string[]> {
    const rows = (await this.conn('audit_logs').distinct('action').orderBy('action')) as { action: string }[];
    return rows.map((r) => r.action);
  }

  /**
   * Deletes sealed entries older than the cutoff, from the start of the hash chain only, so what is
   * kept is still one unbroken chain (an entry sealed late, with an older time, waits for its
   * neighbours).
   */
  async purgeOlderThan(days: number): Promise<number> {
    const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
    const firstKept = (await this.conn('audit_logs').whereNotNull('seq').andWhere('occurred_at', '>=', cutoff).min<{ seq: number | string | null }>({ seq: 'seq' }).first())?.seq;
    const q = this.conn('audit_logs').whereNotNull('seq').andWhere('occurred_at', '<', cutoff);
    if (firstKept !== null && firstKept !== undefined) q.andWhere('seq', '<', Number(firstKept));
    return q.delete();
  }
}
