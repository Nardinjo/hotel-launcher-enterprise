import { db } from '../database/knex.js';
import { logger } from '../config/logger.js';
import { DeviceRepository } from '../repositories/device.repository.js';
import { commandService } from '../services/command.service.js';
import { deviceService } from '../services/device.service.js';
import { monitoringService } from '../services/monitoring.service.js';
import { assistService } from '../services/assist.service.js';
import { messageService } from '../services/message.service.js';

export const SNAPSHOT_INTERVAL_MS = 5 * 60_000;
const SWEEP_INTERVAL_MS = 30_000;
const SNAPSHOT_RETENTION_DAYS = 90;

/** Records fleet status per hotel so the dashboard can chart trends. */
export async function takeFleetSnapshot(): Promise<void> {
  const counts = await new DeviceRepository().statusCountsByHotel();
  const byHotel = new Map<string | null, { online: number; offline: number; warning: number }>();
  for (const c of counts) {
    const entry = byHotel.get(c.hotel_id) ?? { online: 0, offline: 0, warning: 0 };
    if (c.status === 'online' || c.status === 'offline' || c.status === 'warning') entry[c.status] += c.n;
    byHotel.set(c.hotel_id, entry);
  }
  if (!byHotel.size) return;
  // Snap timestamps to the interval so points from different hotels line up.
  const takenAt = new Date(Math.floor(Date.now() / SNAPSHOT_INTERVAL_MS) * SNAPSHOT_INTERVAL_MS).toISOString();
  await db.transaction(async (trx) => {
    await trx('fleet_snapshots').where({ taken_at: takenAt }).delete();
    await trx('fleet_snapshots').insert([...byHotel.entries()].map(([hotel_id, c]) => ({ taken_at: takenAt, hotel_id, ...c })));
  });
}

export function startFleetJobs(): () => void {
  const sweep = async () => {
    try {
      const n = await deviceService.sweepStale();
      if (n) logger.info({ devices: n }, 'Marked silent devices offline');
    } catch (err) {
      logger.error({ err }, 'Device offline sweep failed');
    }
    try {
      const raised = await monitoringService.evaluate();
      if (raised.offline || raised.outages) logger.info(raised, 'Raised offline and outage alerts');
    } catch (err) {
      logger.error({ err }, 'Alert evaluation failed');
    }
    try {
      const ended = await assistService.sweep();
      if (ended) logger.info({ sessions: ended }, 'Ended remote assistance sessions past their time limit');
    } catch (err) {
      logger.error({ err }, 'Remote assistance sweep failed');
    }
    try {
      const sent = await messageService.sendDue();
      if (sent) logger.info({ messages: sent }, 'Sent scheduled messages');
    } catch (err) {
      logger.error({ err }, 'Sending scheduled messages failed');
    }
    try {
      const expired = await commandService.expireDue();
      if (expired) logger.info({ commands: expired }, 'Expired undelivered commands');
    } catch (err) {
      logger.error({ err }, 'Command expiry failed');
    }
  };
  const snapshot = async () => {
    try {
      await takeFleetSnapshot();
      const cutoff = new Date(Date.now() - SNAPSHOT_RETENTION_DAYS * 86_400_000).toISOString();
      await db('fleet_snapshots').where('taken_at', '<', cutoff).delete();
    } catch (err) {
      logger.error({ err }, 'Fleet snapshot failed');
    }
  };
  const timers = [setInterval(sweep, SWEEP_INTERVAL_MS), setInterval(snapshot, SNAPSHOT_INTERVAL_MS)];
  for (const t of timers) t.unref();
  void sweep().then(snapshot);
  return () => timers.forEach(clearInterval);
}
