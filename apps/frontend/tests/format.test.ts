import { describe, expect, it } from 'vitest';
import { describeUserAgent, formatRelative, humanizeAction } from '../src/utils/format';
import { defaultPath } from '../src/utils/navigation';

describe('format helpers', () => {
  it('humanizes audit actions', () => {
    expect(humanizeAction('user.password_reset')).toBe('User password reset');
  });

  it('formats relative times', () => {
    const now = Date.parse('2026-01-01T12:00:00Z');
    expect(formatRelative(null)).toBe('Never');
    expect(formatRelative('2026-01-01T11:58:00Z', now)).toMatch(/2 minutes ago/);
  });

  it('describes user agents', () => {
    expect(describeUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36')).toBe('Chrome on Windows');
    expect(describeUserAgent(null)).toBe('Unknown device');
  });
});

describe('navigation', () => {
  it('lands on the first permitted page', () => {
    expect(defaultPath(() => true)).toBe('/admin/users');
    expect(defaultPath((...p) => p.every((x) => x === 'audit.read'))).toBe('/admin/audit');
    expect(defaultPath((...p) => p.length === 0)).toBe('/account');
  });
});
