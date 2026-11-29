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

/** What one sweep did; each part runs even when another fails. */
export interface FleetSweepResult {
  markedOffline: number;
  offlineAlerts: number;
  outageAlerts: number;
  assistEnded: number;
  messagesSent: number;
  commandsExpired: number;
}

/** The 30-second sweep: silent TVs offline, offline and outage alerts, assistance limits, scheduled messages, command expiry. */
export async function runFleetSweep(): Promise<FleetSweepResult> {
  const result: FleetSweepResult = { markedOffline: 0, offlineAlerts: 0, outageAlerts: 0, assistEnded: 0, messagesSent: 0, commandsExpired: 0 };
  const step = async (what: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (err) {
      logger.error({ err }, `${what} failed`);
    }
  };
  await step('Device offline sweep', async () => {
    result.markedOffline = await deviceService.sweepStale();
    if (result.markedOffline) logger.info({ devices: result.markedOffline }, 'Marked silent devices offline');
  });
  await step('Alert evaluation', async () => {
    const raised = await monitoringService.evaluate();
    result.offlineAlerts = raised.offline;
    result.outageAlerts = raised.outages;
    if (raised.offline || raised.outages) logger.info(raised, 'Raised offline and outage alerts');
  });
  await step('Remote assistance sweep', async () => {
    result.assistEnded = await assistService.sweep();
    if (result.assistEnded) logger.info({ sessions: result.assistEnded }, 'Ended remote assistance sessions past their time limit');
  });
  await step('Sending scheduled messages', async () => {
    result.messagesSent = await messageService.sendDue();
    if (result.messagesSent) logger.info({ messages: result.messagesSent }, 'Sent scheduled messages');
  });
  await step('Command expiry', async () => {
    result.commandsExpired = await commandService.expireDue();
    if (result.commandsExpired) logger.info({ commands: result.commandsExpired }, 'Expired undelivered commands');
  });
  return result;
}

/** Records a fleet snapshot and drops snapshots past their retention. */
export async function runFleetSnapshot(): Promise<void> {
  try {
    await takeFleetSnapshot();
    const cutoff = new Date(Date.now() - SNAPSHOT_RETENTION_DAYS * 86_400_000).toISOString();
    await db('fleet_snapshots').where('taken_at', '<', cutoff).delete();
  } catch (err) {
    logger.error({ err }, 'Fleet snapshot failed');
  }
}

export function startFleetJobs(): () => void {
  const sweep = () => void runFleetSweep();
  const timers = [setInterval(sweep, SWEEP_INTERVAL_MS), setInterval(() => void runFleetSnapshot(), SNAPSHOT_INTERVAL_MS)];
  for (const t of timers) t.unref();
  void runFleetSweep().then(runFleetSnapshot);
  return () => timers.forEach(clearInterval);
}
