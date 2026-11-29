import { db, type DbOrTrx } from '../database/knex.js';
import type { RefreshTokenRow } from '../models/refresh-token.model.js';
import { nowIso } from '../utils/time.js';

export class RefreshTokenRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  withTransaction(trx: DbOrTrx): RefreshTokenRepository {
    return new RefreshTokenRepository(trx);
  }

  findByHash(tokenHash: string): Promise<RefreshTokenRow | undefined> {
    return this.conn<RefreshTokenRow>('refresh_tokens').where({ token_hash: tokenHash }).first();
  }

  findById(id: string): Promise<RefreshTokenRow | undefined> {
    return this.conn<RefreshTokenRow>('refresh_tokens').where({ id }).first();
  }

  async insert(row: RefreshTokenRow): Promise<void> {
    await this.conn('refresh_tokens').insert(row);
  }

  async markRotated(id: string, replacedById: string): Promise<number> {
    const now = nowIso();
    return this.conn('refresh_tokens')
      .where({ id })
      .whereNull('revoked_at')
      .update({ revoked_at: now, revoked_reason: 'rotated', replaced_by_id: replacedById, last_used_at: now });
  }

  async revokeFamily(familyId: string, reason: string): Promise<number> {
    return this.conn('refresh_tokens').where({ family_id: familyId }).whereNull('revoked_at').update({ revoked_at: nowIso(), revoked_reason: reason });
  }

  async revokeAllForUser(userId: string, reason: string, exceptFamilyId?: string): Promise<number> {
    const q = this.conn('refresh_tokens').where({ user_id: userId }).whereNull('revoked_at');
    if (exceptFamilyId) q.andWhereNot('family_id', exceptFamilyId);
    return q.update({ revoked_at: nowIso(), revoked_reason: reason });
  }

  /** Active sessions: the live (unrevoked, unexpired) token of each family. */
  activeForUser(userId: string): Promise<RefreshTokenRow[]> {
    return this.conn<RefreshTokenRow>('refresh_tokens')
      .where({ user_id: userId })
      .whereNull('revoked_at')
      .andWhere('expires_at', '>', nowIso())
      .orderBy('last_used_at', 'desc');
  }

  /** First-issued token of a family; its created_at is when the session began. */
  async familyStartedAt(familyIds: string[]): Promise<Map<string, string | Date>> {
    const map = new Map<string, string | Date>();
    if (!familyIds.length) return map;
    const rows = (await this.conn('refresh_tokens').whereIn('family_id', familyIds).groupBy('family_id').select('family_id').min({ started: 'created_at' })) as {
      family_id: string;
      started: string | Date;
    }[];
    for (const r of rows) map.set(r.family_id, r.started);
    return map;
  }

  /** Deletes tokens that expired or were revoked more than `olderThanDays` ago. */
  async purge(olderThanDays: number): Promise<number> {
    const cutoff = new Date(Date.now() - olderThanDays * 86_400_000).toISOString();
    return this.conn('refresh_tokens')
      .where('expires_at', '<', cutoff)
      .orWhere((w) => w.whereNotNull('revoked_at').andWhere('revoked_at', '<', cutoff))
      .delete();
  }
}
