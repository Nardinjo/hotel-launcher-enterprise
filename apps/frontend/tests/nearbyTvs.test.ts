import { describe, expect, it } from 'vitest';
import { describeLanTv } from '../src/pages/devices/NearbyTvs';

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
