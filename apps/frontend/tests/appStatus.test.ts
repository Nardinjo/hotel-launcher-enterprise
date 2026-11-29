import { describe, expect, it } from 'vitest';
import { installSummaryText } from '../src/pages/apps/appStatus';
import { formatBytes } from '../src/utils/format';

describe('app status text', () => {
  it('formats sizes in binary units', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(300 * 1024 * 1024)).toBe('300 MB');
    expect(formatBytes(42.25 * 1024 * 1024)).toBe('42.3 MB');
    expect(formatBytes(3 * 1024 ** 4)).toBe('3072 GB');
  });

  it('summarises installs across TVs', () => {
    expect(installSummaryText({ devices: 0, upToDate: 0, pending: 0, failed: 0 }, false)).toBe('Not rolled out');
    expect(installSummaryText({ devices: 0, upToDate: 0, pending: 0, failed: 0 }, true)).toBe('No TVs in these hotels');
    expect(installSummaryText({ devices: 1, upToDate: 1, pending: 0, failed: 0 }, true)).toBe('1 of 1 TV up to date');
    expect(installSummaryText({ devices: 14, upToDate: 11, pending: 2, failed: 1 }, true)).toBe('11 of 14 TVs up to date · 2 updating · 1 failed');
    expect(installSummaryText({ devices: 4, upToDate: 3, pending: 0, failed: 0 }, true, true)).toBe('On 3 of 4 TVs');
  });
});
