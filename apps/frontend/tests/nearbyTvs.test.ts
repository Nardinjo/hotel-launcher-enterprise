import { describe, expect, it } from 'vitest';
import type { Device } from '@hle/shared';
import { describeLanTv, lanTvAction } from '../src/pages/devices/NearbyTvs';
import { compareVersions, relayCandidates } from '../src/pages/devices/lanRelay';

describe('TVs found through another TV', () => {
  it('says what is at each address', () => {
    expect(describeLanTv({ ip: '192.168.1.20', device: { id: 'd', name: 'Living TV', roomNumber: '101', launcherVersion: '1.1.5' }, pending: null })).toBe(
      'Living TV, room 101 · launcher 1.1.5',
    );
    expect(describeLanTv({ ip: '192.168.1.30', device: null, pending: { id: 'p', pairingCode: 'K7Q-2MX', model: 'CHiQ TV' } })).toBe(
      'CHiQ TV waiting to be added (code K7Q-2MX)',
    );
    expect(describeLanTv({ ip: '192.168.1.40', device: null, pending: null })).toBe('No Hotel Launcher yet');
  });
});

describe('adding TVs through a TV of the hotel', () => {
  it('names the button for each TV found', () => {
    expect(lanTvAction({ ip: '192.168.1.20', device: { id: 'd', name: 'TV', roomNumber: null, launcherVersion: '1.1.6' }, pending: null })).toBe('Update');
    expect(lanTvAction({ ip: '192.168.1.30', device: null, pending: { id: 'p', pairingCode: 'K7Q-2MX', model: 'TV' } })).toBe('Add');
    expect(lanTvAction({ ip: '192.168.1.40', device: null, pending: null })).toBe('Install');
  });

  it('compares launcher versions by number', () => {
    expect(compareVersions('1.1.10', '1.1.6')).toBeGreaterThan(0);
    expect(compareVersions('1.1.5', '1.1.6')).toBeLessThan(0);
    expect(compareVersions('1.1.6-debug', '1.1.6')).toBe(0);
    expect(compareVersions('', '1.1.6')).toBeLessThan(0);
  });

  it('picks TVs that are on and new enough, online ones first', () => {
    const tv = (id: string, status: Device['status'], launcherVersion: string, lastSeenAt = '2026-11-30T10:00:00Z') =>
      ({ id, status, launcherVersion, lastSeenAt }) as Device;
    const picked = relayCandidates([
      tv('old', 'online', '1.1.5'),
      tv('off', 'offline', '1.1.6'),
      tv('warn', 'warning', '1.1.6', '2026-11-30T11:00:00Z'),
      tv('ok', 'online', '1.2.0'),
    ]);
    expect(picked.map((d) => d.id)).toEqual(['ok', 'warn']);
  });
});
