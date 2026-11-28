import { db, type DbOrTrx } from '../database/knex.js';
import type { EnrollmentTokenRow } from '../models/fleet.model.js';

export class EnrollmentRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  withTransaction(trx: DbOrTrx): EnrollmentRepository {
    return new EnrollmentRepository(trx);
  }

  findByHash(hash: string): Promise<EnrollmentTokenRow | undefined> {
    return this.conn<EnrollmentTokenRow>('enrollment_tokens').where({ token_hash: hash }).first();
  }

  findById(id: string): Promise<EnrollmentTokenRow | undefined> {
    return this.conn<EnrollmentTokenRow>('enrollment_tokens').where({ id }).first();
  }

  listForHotel(hotelId: string): Promise<EnrollmentTokenRow[]> {
    return this.conn<EnrollmentTokenRow>('enrollment_tokens').where({ hotel_id: hotelId }).orderBy('created_at', 'desc');
  }

  async insert(row: EnrollmentTokenRow): Promise<void> {
    await this.conn('enrollment_tokens').insert(row);
  }

  /** Atomically consumes one use; returns false if the token was exhausted, revoked or expired meanwhile. */
  async consume(id: string, nowIso: string): Promise<boolean> {
    const updated = await this.conn('enrollment_tokens')
      .where({ id })
      .whereNull('revoked_at')
      .andWhere('expires_at', '>', nowIso)
      .andWhereRaw('use_count < max_uses')
      .increment('use_count', 1);
    return updated === 1;
  }

  async revoke(id: string, nowIso: string): Promise<number> {
    return this.conn('enrollment_tokens').where({ id }).whereNull('revoked_at').update({ revoked_at: nowIso });
  }
}
