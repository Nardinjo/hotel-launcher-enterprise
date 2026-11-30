import type { LanInstall, LanReport, LanStatus, LanTv } from '@hle/shared';
import type { HotelScope } from './hotel-scope.js';
import { deviceService } from './device.service.js';
import { pairingService } from './pairing.service.js';

interface Entry {
  scannedAt: string | null;
  ownIp: string | null;
  ips: string[];
  installs: Map<string, LanInstall>;
  touchedAt: number;
}

/** Scans and installs are short-lived; forget a TV's after a day without news. */
const KEEP_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 10_000;

/**
 * What each TV found on its network and is installing there ("Find TVs on this network").
 * Kept in memory: it only matters while staff watch it, and a TV scans again in seconds.
 */
export class LanService {
  private entries = new Map<string, Entry>();

  report(deviceId: string, input: LanReport): void {
    const now = Date.now();
    const e = this.entry(deviceId, now);
    if (input.scan) {
      e.scannedAt = new Date(now).toISOString();
      e.ownIp = input.scan.ownIp;
      e.ips = [...new Set(input.scan.ips)].filter((ip) => ip !== input.scan!.ownIp).sort(byAddress);
    }
    if (input.install) {
      const { ip, state, message } = input.install;
      e.installs.set(ip, { ip, state, message: message ?? null, updatedAt: new Date(now).toISOString() });
    }
  }

  /** The TV's last scan, with each address matched to the hotel's TVs and the TVs waiting to be added. */
  async status(scope: HotelScope, deviceId: string): Promise<LanStatus> {
    const relay = await deviceService.get(scope, deviceId);
    const e = this.entries.get(deviceId);
    if (!e) return { scannedAt: null, ownIp: null, tvs: [], installs: [] };
    const known = relay.hotelId
      ? (await deviceService.list(scope, { hotelId: relay.hotelId }, { page: 1, pageSize: 2000 }, 'name', 'asc')).data
      : [];
    const pending = await pairingService.list();
    const tvs: LanTv[] = e.ips.map((ip) => {
      const d = known.find((k) => k.ipAddress === ip && k.id !== deviceId);
      const p = d ? undefined : pending.find((x) => x.ipAddress === ip);
      return {
        ip,
        device: d ? { id: d.id, name: d.name, roomNumber: d.roomNumber, launcherVersion: d.launcherVersion } : null,
        pending: p ? { id: p.id, pairingCode: p.pairingCode, model: p.model } : null,
      };
    });
    return { scannedAt: e.scannedAt, ownIp: e.ownIp, tvs, installs: [...e.installs.values()].sort((a, b) => byAddress(a.ip, b.ip)) };
  }

  private entry(deviceId: string, now: number): Entry {
    let e = this.entries.get(deviceId);
    if (!e) {
      this.prune(now);
      e = { scannedAt: null, ownIp: null, ips: [], installs: new Map(), touchedAt: now };
      this.entries.set(deviceId, e);
    }
    e.touchedAt = now;
    return e;
  }

  private prune(now: number) {
    for (const [id, e] of this.entries) if (now - e.touchedAt > KEEP_MS) this.entries.delete(id);
    while (this.entries.size >= MAX_ENTRIES) this.entries.delete(this.entries.keys().next().value!);
  }
}

function byAddress(a: string, b: string): number {
  const n = (ip: string) => ip.split('.').reduce((acc, x) => acc * 256 + Number(x), 0);
  return n(a) - n(b);
}

export const lanService = new LanService();
