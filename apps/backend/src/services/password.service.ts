import argon2 from 'argon2';
import { passwordPolicyErrors } from '@hle/shared';
import { isCommonPassword } from '../security/common-passwords.js';
import { Errors } from '../utils/errors.js';
import { settingsService } from './settings.service.js';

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

  /** Checks a new password against the rules, with the minimum length from System settings. */
  async assertPolicy(password: string): Promise<void> {
    const errors = passwordPolicyErrors(password, (await settingsService.current()).passwordMinLength);
    if (!errors.length && isCommonPassword(password)) errors.push('This password is too easy to guess: avoid a common word with numbers or symbols added');
    if (errors.length) throw Errors.validation([{ path: 'password', message: errors.join('; ') }]);
  },
};
