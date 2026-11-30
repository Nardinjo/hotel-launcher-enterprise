import type { Device } from '@hle/shared';

/** The first launcher version that can find and set up other TVs on its network. */
export const LAN_MIN_VERSION = '1.1.6';

/** Compares dotted version numbers ("1.1.10" > "1.1.6"); anything after the numbers is ignored. */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => (v.match(/^\d+(\.\d+)*/)?.[0] ?? '0').split('.').map(Number);
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Whether this TV's launcher can find and set up other TVs. */
export const canRelay = (d: Pick<Device, 'launcherVersion'>) => compareVersions(d.launcherVersion || '0', LAN_MIN_VERSION) >= 0;

/** TVs of a hotel that can set up the others right now: switched on and new enough, the healthiest first. */
export function relayCandidates(devices: Device[]): Device[] {
  const rank = (d: Device) => (d.status === 'online' ? 0 : 1);
  return devices
    .filter((d) => d.status !== 'offline' && canRelay(d))
    .sort((a, b) => rank(a) - rank(b) || (b.lastSeenAt ?? '').localeCompare(a.lastSeenAt ?? ''));
}
