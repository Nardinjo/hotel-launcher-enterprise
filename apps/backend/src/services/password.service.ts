import argon2 from 'argon2';
import { passwordPolicyErrors } from '@hle/shared';
import { Errors } from '../utils/errors.js';

const HASH_OPTIONS = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

let dummyHash: Promise<string> | null = null;

export const passwordService = {
  hash(plain: string): Promise<string> {
    return argon2.hash(plain, HASH_OPTIONS);
  },

  async verify(hash: string, plain: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, plain);
    } catch {
      return false;
    }
  },

  needsRehash(hash: string): boolean {
    return argon2.needsRehash(hash, HASH_OPTIONS);
  },

  /** Spends the same time as a real verification so unknown accounts can't be detected by timing. */
  async verifyAgainstDummy(plain: string): Promise<void> {
    dummyHash ??= argon2.hash('dummy-password-for-timing-equalization', HASH_OPTIONS);
    await argon2.verify(await dummyHash, plain).catch(() => false);
  },

  assertPolicy(password: string): void {
    const errors = passwordPolicyErrors(password);
    if (errors.length) throw Errors.validation([{ path: 'password', message: errors.join('; ') }]);
  },
};
