import { describe, expect, it } from 'vitest';
import { isTwoFactorChallenge, normaliseSecondFactor, RECOVERY_CODE_PATTERN, type LoginResult } from '@hle/shared';
import { CONTENT_SECURITY_POLICY } from '../vite.config';

describe('two-step sign-in helpers', () => {
  it('tells a challenge from a session', () => {
    const challenge: LoginResult = { twoFactorRequired: true, challengeToken: 't', expiresAt: '2026-11-29T10:00:00Z' };
    expect(isTwoFactorChallenge(challenge)).toBe(true);
    expect(isTwoFactorChallenge({ accessToken: 'a', accessTokenExpiresAt: '', user: {} as never })).toBe(false);
  });

  it('accepts codes however they are typed', () => {
    expect(normaliseSecondFactor(' 123 456 ')).toBe('123456');
    expect(normaliseSecondFactor('ABCDE-FGHIJ')).toBe('abcdefghij');
    expect(RECOVERY_CODE_PATTERN.test('abcde-fgh2j')).toBe(true);
    expect(RECOVERY_CODE_PATTERN.test('abcde-fgh1j')).toBe(false);
  });
});

describe('content security policy', () => {
  it('only runs scripts from this site and allows no plugins', () => {
    expect(CONTENT_SECURITY_POLICY).toContain("script-src 'self'");
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/script-src[^;]*unsafe/);
    expect(CONTENT_SECURITY_POLICY).toContain("object-src 'none'");
  });
});
