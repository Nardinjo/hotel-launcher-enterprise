import { describe, expect, it } from 'vitest';
import { normalizeIp } from '../../src/services/pairing.service.js';

describe('normalizeIp', () => {
  it('treats IPv4-mapped IPv6 and plain IPv4 as the same address', () => {
    expect(normalizeIp('::ffff:203.0.113.9')).toBe('203.0.113.9');
    expect(normalizeIp(' 203.0.113.9 ')).toBe('203.0.113.9');
    expect(normalizeIp('2001:DB8::1')).toBe('2001:db8::1');
    expect(normalizeIp(null)).toBe('');
    expect(normalizeIp(undefined)).toBe('');
  });
});
