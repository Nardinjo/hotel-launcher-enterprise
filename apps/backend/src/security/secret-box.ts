import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { AppError } from '../utils/errors.js';

/**
 * Encryption at rest for secrets the platform must read back (webhook URLs and signing keys, guest
 * Wi-Fi passwords, authenticator secrets). AES-256-GCM with a random 96-bit IV per value; the
 * stored form names the key that sealed it, so keys can be rotated: the old key goes to
 * DATA_ENCRYPTION_PREVIOUS_KEYS and `reseal` re-encrypts everything on the next start.
 *
 *   enc1:<key id>:<base64url(iv | tag | ciphertext)>
 */
const PREFIX = 'enc1';
const IV_BYTES = 12;
const TAG_BYTES = 16;

interface Key {
  id: string;
  bytes: Buffer;
}

const keyId = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex').slice(0, 8);
const toKey = (bytes: Buffer): Key => ({ id: keyId(bytes), bytes });

/** Without DATA_ENCRYPTION_KEY (development and tests only; production refuses to start) the key is derived from the JWT secret. */
export const encryptionKeySource: 'configured' | 'derived' = env.DATA_ENCRYPTION_KEY ? 'configured' : 'derived';

const current: Key = toKey(
  env.DATA_ENCRYPTION_KEY
    ? Buffer.from(env.DATA_ENCRYPTION_KEY, 'base64')
    : Buffer.from(hkdfSync('sha256', env.JWT_ACCESS_SECRET, 'hle-data-encryption', 'v1', 32)),
);
const previous: Key[] = (env.DATA_ENCRYPTION_PREVIOUS_KEYS ?? '')
  .split(',')
  .map((k) => k.trim())
  .filter(Boolean)
  .map((k) => toKey(Buffer.from(k, 'base64')));
const keys = new Map([current, ...previous].map((k) => [k.id, k]));

if (encryptionKeySource === 'derived' && env.NODE_ENV === 'development') {
  logger.warn('DATA_ENCRYPTION_KEY is not set; stored secrets are encrypted with a key derived from JWT_ACCESS_SECRET');
}

export const isSealed = (value: string | null | undefined): boolean => typeof value === 'string' && value.startsWith(`${PREFIX}:`);

export const secretBox = {
  currentKeyId: current.id,

  /** Encrypts a value; empty and null values stay as they are (nothing to hide). */
  seal<T extends string | null>(plain: T): T {
    if (plain === null || plain === '' || isSealed(plain)) return plain;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', current.bytes, iv);
    const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return `${PREFIX}:${current.id}:${Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url')}` as T;
  },

  /** Decrypts a sealed value. Plain values written before encryption existed are returned unchanged. */
  open<T extends string | null>(stored: T): T {
    if (stored === null || !isSealed(stored)) return stored;
    const [, id, data] = stored.split(':');
    const key = keys.get(id ?? '');
    if (!key || !data) throw new AppError(500, 'ENCRYPTION_KEY_MISSING', 'A stored secret was encrypted with a key this server does not have. Add it to DATA_ENCRYPTION_PREVIOUS_KEYS.');
    const raw = Buffer.from(data, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key.bytes, raw.subarray(0, IV_BYTES));
    decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    try {
      return Buffer.concat([decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]).toString('utf8') as T;
    } catch {
      throw new AppError(500, 'ENCRYPTION_INVALID', 'A stored secret could not be decrypted: it was changed or the key is wrong.');
    }
  },

  /** Whether a stored value should be (re-)encrypted with the current key. */
  needsReseal(stored: string | null): boolean {
    if (stored === null || stored === '') return false;
    return !isSealed(stored) || stored.split(':')[1] !== current.id;
  },

  /** Whether this server can open a stored value. */
  canOpen(stored: string | null): boolean {
    return !isSealed(stored) || keys.has(stored!.split(':')[1] ?? '');
  },
};
