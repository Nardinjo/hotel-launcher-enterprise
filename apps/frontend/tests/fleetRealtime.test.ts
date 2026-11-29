import { describe, expect, it } from 'vitest';
import type { Device, Paginated } from '@hle/shared';
import { patchDevicePage } from '../src/hooks/useFleetRealtime';

const tv = (id: string, cpu: number) => ({ id, name: id, status: 'online', metrics: { cpuPercent: cpu } }) as unknown as Device;

describe('patchDevicePage', () => {
  const page: Paginated<Device> = { data: [tv('a', 10), tv('b', 20)], meta: { page: 1, pageSize: 25, total: 2, totalPages: 1 } };

  it('swaps in the TVs that changed and keeps the order', () => {
    const next = patchDevicePage(page, new Map([['b', tv('b', 55)]]))!;
    expect(next.data.map((d) => [d.id, d.metrics?.cpuPercent])).toEqual([['a', 10], ['b', 55]]);
    expect(next.meta).toBe(page.meta);
  });

  it('leaves pages without those TVs untouched, so nothing re-renders', () => {
    expect(patchDevicePage(page, new Map([['z', tv('z', 1)]]))).toBe(page);
    expect(patchDevicePage(undefined, new Map())).toBeUndefined();
  });
});
