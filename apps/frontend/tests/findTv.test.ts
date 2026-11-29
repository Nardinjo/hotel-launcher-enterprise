import { describe, expect, it } from 'vitest';
import type { PendingDevice } from '@hle/shared';
import { waitingTvsAtIp, waitingTvsOnMyNetwork } from '../src/pages/devices/FindTvDialog';

const tv = (id: string, extra: Partial<PendingDevice>): PendingDevice => ({
  id, pairingCode: 'AAA-BBB', hardwareId: id, serial: '', macAddress: '', manufacturer: '', model: '', androidVersion: '', launcherVersion: '',
  ipAddress: '', online: true, sameNetwork: false, firstSeenAt: '2026-11-29T10:00:00Z', lastSeenAt: '2026-11-29T10:00:00Z', knownDevice: null, ...extra,
});

describe('finding a TV to add', () => {
  const list = [
    tv('a', { ipAddress: '192.168.1.101', lastSeenAt: '2026-11-29T10:05:00Z' }),
    tv('b', { ipAddress: '192.168.1.101', sameNetwork: true, lastSeenAt: '2026-11-29T10:01:00Z' }),
    tv('c', { ipAddress: '192.168.1.10', sameNetwork: true, online: false }),
  ];

  it('matches the IP address exactly, TVs on this network first', () => {
    expect(waitingTvsAtIp(list, ' 192.168.1.101 ').map((d) => d.id)).toEqual(['b', 'a']);
    expect(waitingTvsAtIp(list, '192.168.1.1')).toEqual([]);
  });

  it('lists switched-on TVs on this network', () => {
    expect(waitingTvsOnMyNetwork(list).map((d) => d.id)).toEqual(['b']);
  });
});
