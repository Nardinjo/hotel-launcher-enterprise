import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, matchTotp, newRecoveryCodes, otpauthUrl, timeStep, totpCode } from '../../src/security/totp.js';

// RFC 6238 appendix B: SHA-1 with the ASCII key "12345678901234567890"; authenticator apps show the last 6 digits.
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));
const RFC_VECTORS: [number, string][] = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130'],
];

describe('TOTP (RFC 6238)', () => {
  it('matches the RFC test vectors', () => {
    expect(RFC_SECRET).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    for (const [seconds, code] of RFC_VECTORS) expect(totpCode(RFC_SECRET, timeStep(seconds * 1000))).toBe(code.slice(-6));
  });

  it('round-trips base32 and ignores spaces, dashes and case in typed keys', () => {
    const bytes = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255, 77]);
    const text = base32Encode(bytes);
    expect(base32Decode(text)).toEqual(bytes);
    expect(base32Decode(text.toLowerCase().replace(/(.{4})/g, '$1 '))).toEqual(bytes);
  });

  it('accepts one step of drift either way and refuses replays', () => {
    const now = 1_800_000_000_000;
    const step = timeStep(now);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step), null, now)).toBe(step);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 1), null, now)).toBe(step - 1);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step + 1), null, now)).toBe(step + 1);
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step - 2), null, now)).toBeNull();
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step), step, now)).toBeNull();
    expect(matchTotp(RFC_SECRET, totpCode(RFC_SECRET, step + 1), step, now)).toBe(step + 1);
    expect(matchTotp(RFC_SECRET, '12345', null, now)).toBeNull();
    expect(matchTotp(RFC_SECRET, 'abcdef', null, now)).toBeNull();
  });

  it('makes ten distinct recovery codes and an otpauth address apps can scan', () => {
    const codes = newRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
    const url = new URL(otpauthUrl(RFC_SECRET, 'ana@hotel.test', 'Hotel Launcher'));
    expect(url.protocol).toBe('otpauth:');
    expect(url.searchParams.get('secret')).toBe(RFC_SECRET);
    expect(url.searchParams.get('issuer')).toBe('Hotel Launcher');
    expect(decodeURIComponent(url.pathname)).toContain('ana@hotel.test');
  });
});
