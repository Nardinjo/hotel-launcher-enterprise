import type { JobStatus } from '@hle/shared';
import { db, type DbOrTrx } from '../database/knex.js';
import { databaseClient } from '../database/introspect.js';
import { paginate, type PageRequest } from '../utils/pagination.js';

export interface JobRow {
  id: string;
  type: string;
  payload: string;
  status: JobStatus;
  attempts: number;
  max_attempts: number;
  run_at: string | Date;
  locked_at: string | Date | null;
  locked_by: string | null;
  last_error: string | null;
  unique_key: string | null;
  created_at: string | Date;
  updated_at: string | Date;
  finished_at: string | Date | null;
}

export class JobRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  /** Adds a job. With a unique key already used, nothing is added and false comes back. */
  async insert(row: JobRow): Promise<boolean> {
    const q = this.conn('background_jobs').insert(row);
    if (!row.unique_key) {
      await q;
      return true;
    }
    const inserted = (await q.onConflict('unique_key').ignore().returning('id')) as unknown[];
    return inserted.length > 0;
  }

  /**
   * Marks up to `limit` due jobs as running for this worker and returns them. On PostgreSQL several
   * server instances can claim at once: SKIP LOCKED gives each job to one of them.
   */
  async claim(limit: number, worker: string, now: string): Promise<JobRow[]> {
    if (databaseClient() === 'postgres') {
      const { rows } = (await this.conn.raw(
        `UPDATE background_jobs SET status = 'running', attempts = attempts + 1, locked_at = ?, locked_by = ?, updated_at = ?
         WHERE id IN (SELECT id FROM background_jobs WHERE status = 'queued' AND run_at <= ? ORDER BY run_at LIMIT ? FOR UPDATE SKIP LOCKED)
         RETURNING *`,
        [now, worker, now, now, limit],
      )) as { rows: JobRow[] };
      return rows;
    }
    return this.conn.transaction(async (trx) => {
      const ids = (await trx('background_jobs').where('status', 'queued').where('run_at', '<=', now).orderBy('run_at').limit(limit).pluck('id')) as string[];
      if (!ids.length) return [];
      await trx('background_jobs').whereIn('id', ids).update({ status: 'running', attempts: trx.raw('attempts + 1'), locked_at: now, locked_by: worker, updated_at: now });
      return trx<JobRow>('background_jobs').whereIn('id', ids);
    });
  }

  async succeed(id: string, now: string): Promise<void> {
    await this.conn('background_jobs').where({ id }).update({ status: 'succeeded', last_error: null, locked_at: null, finished_at: now, updated_at: now });
  }

  /** After a failed attempt: queued again for `retryAt`, or failed for good when null. */
  async fail(id: string, error: string, retryAt: string | null, now: string): Promise<void> {
    await this.conn('background_jobs')
      .where({ id })
      .update(retryAt ? { status: 'queued', run_at: retryAt, last_error: error, locked_at: null, updated_at: now } : { status: 'failed', last_error: error, locked_at: null, finished_at: now, updated_at: now });
  }

  /** Jobs whose server stopped while running them go back in the queue. */
  async requeueStale(lockedBefore: string, now: string): Promise<number> {
    return this.conn('background_jobs').where('status', 'running').where('locked_at', '<', lockedBefore).update({ status: 'queued', run_at: now, locked_at: null, updated_at: now });
  }

  findById(id: string): Promise<JobRow | undefined> {
    return this.conn<JobRow>('background_jobs').where({ id }).first();
  }

  /** A failed job runs again, with its attempts counted afresh. */
  async retry(id: string, now: string): Promise<boolean> {
    const n = await this.conn('background_jobs').where({ id, status: 'failed' }).update({ status: 'queued', attempts: 0, run_at: now, finished_at: null, updated_at: now });
    return n > 0;
  }

  list<Out>(filter: { status?: JobStatus; type?: string }, page: PageRequest, map: (rows: JobRow[]) => Out[]) {
    const q = this.conn('background_jobs').select('*');
    if (filter.status) q.where('status', filter.status);
    if (filter.type) q.where('type', filter.type);
    return paginate<JobRow, Out>(q, page, [{ column: 'created_at', order: 'desc' }, { column: 'id', order: 'desc' }], map);
  }

  async countByStatus(): Promise<Record<JobStatus, number>> {
    const rows = (await this.conn('background_jobs').whereIn('status', ['queued', 'running', 'failed']).groupBy('status').select('status').count({ n: '*' })) as { status: JobStatus; n: number | string }[];
    const out: Record<JobStatus, number> = { queued: 0, running: 0, succeeded: 0, failed: 0 };
    for (const r of rows) out[r.status] = Number(r.n);
    return out;
  }

  async succeededSince(since: string): Promise<number> {
    const row = (await this.conn('background_jobs').where('status', 'succeeded').where('finished_at', '>=', since).count({ n: '*' }).first()) as { n: number | string } | undefined;
    return Number(row?.n ?? 0);
  }

  async oldestDue(now: string): Promise<string | Date | null> {
    const row = (await this.conn('background_jobs').where('status', 'queued').where('run_at', '<=', now).min({ at: 'run_at' }).first()) as { at: string | Date | null } | undefined;
    return row?.at ?? null;
  }

  async distinctTypes(): Promise<string[]> {
    return ((await this.conn('background_jobs').distinct('type').orderBy('type')) as { type: string }[]).map((r) => r.type);
  }

  /** Removes finished jobs (succeeded, or failed and not retried) from before `before`. */
  async purgeFinished(before: string): Promise<number> {
    return this.conn('background_jobs').whereIn('status', ['succeeded', 'failed']).where('finished_at', '<', before).delete();
  }
}
