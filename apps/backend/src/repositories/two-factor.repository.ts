import { randomUUID } from 'node:crypto';
import { db, type DbOrTrx } from '../database/knex.js';

/** Authenticator secrets (on `users`, sealed by the service) and recovery codes. */
export class TwoFactorRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  async setPendingSecret(userId: string, sealed: string | null): Promise<void> {
    await this.conn('users').where({ id: userId }).update({ totp_pending_secret: sealed });
  }

  async enable(userId: string, sealedSecret: string, step: number, at: string): Promise<void> {
    await this.conn('users').where({ id: userId }).update({ totp_secret: sealedSecret, totp_pending_secret: null, totp_enabled_at: at, totp_last_step: step, updated_at: at });
  }

  async disable(userId: string, at: string): Promise<void> {
    await this.conn('users').where({ id: userId }).update({ totp_secret: null, totp_pending_secret: null, totp_enabled_at: null, totp_last_step: null, updated_at: at });
    await this.conn('user_recovery_codes').where({ user_id: userId }).delete();
  }

  /** Records that a code for `step` was used; false when that step (or a later one) already was. */
  async claimStep(userId: string, step: number): Promise<boolean> {
    const n = await this.conn('users')
      .where({ id: userId })
      .andWhere((w) => w.whereNull('totp_last_step').orWhere('totp_last_step', '<', step))
      .update({ totp_last_step: step });
    return n === 1;
  }

  async replaceRecoveryCodes(userId: string, hashes: string[], at: string): Promise<void> {
    await this.conn('user_recovery_codes').where({ user_id: userId }).delete();
    await this.conn('user_recovery_codes').insert(hashes.map((code_hash) => ({ id: randomUUID(), user_id: userId, code_hash, used_at: null, created_at: at })));
  }

  /** Marks an unused code as used; false when there is no such unused code. */
  async useRecoveryCode(userId: string, hash: string, at: string): Promise<boolean> {
    const n = await this.conn('user_recovery_codes').where({ user_id: userId, code_hash: hash }).whereNull('used_at').update({ used_at: at });
    return n === 1;
  }

  async recoveryCodesLeft(userId: string): Promise<number> {
    const row = await this.conn('user_recovery_codes').where({ user_id: userId }).whereNull('used_at').count<{ n: number | string }[]>({ n: '*' }).first();
    return Number(row?.n ?? 0);
  }
}
