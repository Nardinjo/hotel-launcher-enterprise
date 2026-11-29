import { createHash } from 'node:crypto';
import type { AuditIntegrity } from '@hle/shared';
import { logger } from '../config/logger.js';
import { db, type DbOrTrx } from '../database/knex.js';
import { databaseClient } from '../database/introspect.js';
import type { AuditLogRow } from '../models/audit-log.model.js';
import { parseJson, toIsoRequired } from '../utils/time.js';

/**
 * Makes the audit log tamper-evident. Entries are written as they happen (in the transaction of
 * the change), then sealed into a hash chain in the order they are found: each sealed entry gets
 * the next sequence number and hash = SHA-256(previous hash + the entry's content). Editing an
 * entry changes its hash; removing one breaks the link of the next. Sealing runs in its own short
 * transaction under a lock, so writers never wait for it and several API processes never fork the
 * chain. The newest hash is written to the application log, which lives outside the database.
 *
 * `actor_id` is left out of the hash: deleting a user clears it by foreign key. The actor's email,
 * which stays, is covered.
 */
export type ChainRow = AuditLogRow & { seq: number | string | null; prev_hash: string | null; hash: string | null };

const GENESIS = '0'.repeat(64);
const BATCH = 500;
/** Any constant: the PostgreSQL advisory lock that serialises sealing across processes. */
const SEAL_LOCK = 1_746_017_017;

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value as object).sort().map((k) => [k, stable((value as Record<string, unknown>)[k])]));
  }
  return value;
}

export function entryHash(prevHash: string, seq: number, row: AuditLogRow): string {
  const content = JSON.stringify([
    seq,
    row.id,
    toIsoRequired(row.occurred_at),
    row.actor_email,
    row.action,
    row.entity_type,
    row.entity_id,
    row.outcome,
    row.ip_address,
    row.user_agent,
    row.request_id,
    stable(parseJson(row.metadata)),
  ]);
  return createHash('sha256').update(`${prevHash}\n${content}`).digest('hex');
}

export class AuditChainService {
  constructor(private readonly conn: DbOrTrx = db) {}

  /** Seals entries not yet in the chain; returns how many. */
  async sealPending(): Promise<number> {
    let total = 0;
    for (;;) {
      const sealed = await this.conn.transaction(async (trx) => {
        if (databaseClient() === 'postgres') await trx.raw('SELECT pg_advisory_xact_lock(?)', [SEAL_LOCK]);
        const head = (await trx('audit_logs').whereNotNull('seq').orderBy('seq', 'desc').first('seq', 'hash')) as { seq: number | string; hash: string } | undefined;
        const rows = (await trx('audit_logs').whereNull('seq').orderBy([{ column: 'occurred_at' }, { column: 'id' }]).limit(BATCH)) as ChainRow[];
        let seq = head ? Number(head.seq) : 0;
        let prev = head?.hash ?? GENESIS;
        for (const row of rows) {
          seq++;
          const hash = entryHash(prev, seq, row);
          await trx('audit_logs').where('id', row.id).update({ seq, prev_hash: prev, hash });
          prev = hash;
        }
        if (rows.length) logger.info({ auditSeq: seq, auditHash: prev }, 'Audit log sealed');
        return rows.length;
      });
      total += sealed;
      if (sealed < BATCH) return total;
    }
  }

  /** Walks the whole chain. The oldest kept entry is trusted as the start (older ones may have been purged). */
  async verify(): Promise<AuditIntegrity> {
    const pendingRow = await this.conn('audit_logs').whereNull('seq').count<{ n: number | string }[]>({ n: '*' }).first();
    let sealed = 0;
    let expectedSeq: number | null = null;
    let prev: string | null = null;
    let last: ChainRow | null = null;
    let brokenAt: AuditIntegrity['brokenAt'] = null;
    let after = -1;
    while (!brokenAt) {
      const rows = (await this.conn('audit_logs').whereNotNull('seq').andWhere('seq', '>', after).orderBy('seq', 'asc').limit(BATCH)) as ChainRow[];
      if (!rows.length) break;
      for (const row of rows) {
        const seq = Number(row.seq);
        const at = { seq, id: row.id, occurredAt: toIsoRequired(row.occurred_at) };
        if (expectedSeq !== null && (seq !== expectedSeq || row.prev_hash !== prev)) {
          brokenAt = { ...at, reason: 'missing_before' };
          break;
        }
        if (entryHash(row.prev_hash ?? GENESIS, seq, row) !== row.hash) {
          brokenAt = { ...at, reason: 'changed' };
          break;
        }
        sealed++;
        expectedSeq = seq + 1;
        prev = row.hash;
        last = row;
      }
      after = Number(rows[rows.length - 1]!.seq);
    }
    return {
      sealed,
      pending: Number(pendingRow?.n ?? 0),
      ok: brokenAt === null,
      brokenAt,
      head: last ? { seq: Number(last.seq), hash: last.hash!, occurredAt: toIsoRequired(last.occurred_at) } : null,
      checkedAt: new Date().toISOString(),
    };
  }
}

export const auditChainService = new AuditChainService();
