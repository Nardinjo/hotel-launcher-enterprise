/**
 * Setting up TVs through another TV: a TV running Hotel Launcher looks for TVs with network
 * debugging on its own network and installs the launcher on them over adb, as the laptop
 * installer does. The server cannot see a hotel's network; the TV can.
 */

/** Steps of an install, as the TV doing it reports them. */
export const LAN_INSTALL_STATES = ['connecting', 'waiting_allow', 'installing', 'finishing', 'done', 'failed'] as const;
export type LanInstallState = (typeof LAN_INSTALL_STATES)[number];

/** A TV found on the network, with what the server knows about it. */
export interface LanTv {
  ip: string;
  /** Already added to a hotel. */
  device: { id: string; name: string; roomNumber: string | null; launcherVersion: string } | null;
  /** Announced itself and waits to be added. */
  pending: { id: string; pairingCode: string; model: string } | null;
}

export interface LanInstall {
  ip: string;
  state: LanInstallState;
  message: string | null;
  updatedAt: string;
}

/** What one TV last found and is installing. Kept in memory; a server restart forgets it. */
export interface LanStatus {
  scannedAt: string | null;
  /** The TV's own address. */
  ownIp: string | null;
  tvs: LanTv[];
  installs: LanInstall[];
}

/** What the TV sends: a finished scan, or one install step. */
export interface LanReport {
  scan?: { ownIp: string; ips: string[] };
  install?: { ip: string; state: LanInstallState; message?: string | null };
}

/** 192.168.x.x, 10.x.x.x and 172.16-31.x.x: a hotel's own network. */
export function isPrivateIpv4(ip: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number) as [number, number, number, number];
  if ([a, b, c, d].some((n) => n > 255)) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}
