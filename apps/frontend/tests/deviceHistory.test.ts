import { describe, expect, it } from 'vitest';
import type { DeviceMetricSample } from '@hle/shared';
import { toSeries } from '../src/pages/devices/DeviceHealthHistory';
import { normalizeTag, isValidTag } from '../src/pages/devices/TagInput';

const sample = (takenAt: string, cpuPercent: number | null): DeviceMetricSample => ({ takenAt, cpuPercent, memoryUsedPercent: null, storageUsedPercent: null, temperatureC: null, wifiRssi: null });

describe('device health series', () => {
  it('breaks the line where the TV stopped reporting', () => {
    const series = toSeries(
      [sample('2026-11-28T10:00:00Z', 10), sample('2026-11-28T10:05:00Z', 20), sample('2026-11-28T11:00:00Z', 30)],
      'cpuPercent',
    );
    expect(series.map((p) => p.value)).toEqual([10, 20, null, 30]);
    expect(new Date(series[2]!.at).toISOString()).toBe('2026-11-28T10:10:00.000Z');
  });
});

describe('tags', () => {
  it('normalises typed tags the way the server stores them', () => {
    expect(normalizeTag('  Floor 2 ')).toBe('floor-2');
    expect(isValidTag('floor-2')).toBe(true);
    expect(isValidTag('-x')).toBe(false);
    expect(isValidTag('a_b')).toBe(false);
  });
});
