import { describe, expect, it } from 'vitest';
import { describeCommand, pendingCount, supportedBy } from '../src/utils/commands';

describe('describeCommand', () => {
  it('adds the payload to commands that take one', () => {
    expect(describeCommand('set_volume', { level: 30 })).toBe('Set volume to 30%');
    expect(describeCommand('launch_app', { packageName: 'com.netflix.ninja' })).toBe('Open app: com.netflix.ninja');
    expect(describeCommand('reboot', {})).toBe('Restart TV');
  });
});

describe('supportedBy', () => {
  it('knows which provisioning each command needs', () => {
    expect(supportedBy('mute', 'standard')).toBe(true);
    expect(supportedBy('reboot', 'device_admin')).toBe(false);
    expect(supportedBy('reboot', 'device_owner')).toBe(true);
    expect(supportedBy('screen_off', 'device_admin')).toBe(true);
    expect(supportedBy('screen_off', 'standard')).toBe(false);
    expect(supportedBy('reboot', null)).toBeNull();
  });
});

it('counts queued and sent as pending', () => {
  expect(pendingCount({ counts: { queued: 2, sent: 1, succeeded: 4, failed: 1, expired: 0, cancelled: 0 } })).toBe(3);
});
