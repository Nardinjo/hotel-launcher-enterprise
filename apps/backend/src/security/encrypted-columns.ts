import type { DbOrTrx } from '../database/knex.js';
import { logger } from '../config/logger.js';
import { secretBox } from './secret-box.js';

/** Every column that holds a secret sealed with `secretBox`. */
export const ENCRYPTED_COLUMNS: readonly { table: string; columns: readonly string[] }[] = [
  { table: 'hotels', columns: ['wifi_password'] },
  { table: 'notification_channels', columns: ['url', 'secret'] },
  { table: 'users', columns: ['totp_secret', 'totp_pending_secret'] },
];

export interface ResealResult {
  resealed: number;
  /** Values sealed with a key this server does not have. */
  unreadable: number;
}

/**
 * Encrypts values still stored in plain text (written before Phase 17, or restored from an old
 * backup) and re-encrypts values sealed with a previous key. Runs on start and after a restore.
 */
export async function resealAll(conn: DbOrTrx): Promise<ResealResult> {
  const result: ResealResult = { resealed: 0, unreadable: 0 };
  for (const { table, columns } of ENCRYPTED_COLUMNS) {
    const rows = (await conn(table).select('id', ...columns)) as Record<string, string | null>[];
    for (const row of rows) {
      const patch: Record<string, string | null> = {};
      for (const column of columns) {
        const value = row[column] ?? null;
        if (!secretBox.needsReseal(value)) continue;
        if (!secretBox.canOpen(value)) {
          result.unreadable++;
          continue;
        }
        patch[column] = secretBox.seal(secretBox.open(value));
      }
      if (Object.keys(patch).length) {
        await conn(table).where('id', row.id).update(patch);
        result.resealed += Object.keys(patch).length;
      }
    }
  }
  if (result.resealed) logger.info({ resealed: result.resealed, keyId: secretBox.currentKeyId }, 'Encrypted stored secrets with the current key');
  if (result.unreadable) logger.error({ unreadable: result.unreadable }, 'Some stored secrets use an encryption key this server does not have; add it to DATA_ENCRYPTION_PREVIOUS_KEYS');
  return result;
}

/** Counts stored secrets by state, for the security overview. */
export async function encryptionStatus(conn: DbOrTrx): Promise<{ encrypted: number; plain: number; oldKey: number; unreadable: number }> {
  const out = { encrypted: 0, plain: 0, oldKey: 0, unreadable: 0 };
  for (const { table, columns } of ENCRYPTED_COLUMNS) {
    const rows = (await conn(table).select(...columns)) as Record<string, string | null>[];
    for (const row of rows) {
      for (const column of columns) {
        const value = row[column] ?? null;
        if (value === null || value === '') continue;
        if (!secretBox.canOpen(value)) out.unreadable++;
        else if (!value.startsWith('enc1:')) out.plain++;
        else if (secretBox.needsReseal(value)) out.oldKey++;
        else out.encrypted++;
      }
    }
  }
  return out;
}
