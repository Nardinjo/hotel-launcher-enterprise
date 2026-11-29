import { createServer } from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { prepareDatabase } from './database/bootstrap.js';
import { db } from './database/knex.js';
import { startFleetJobs } from './jobs/fleet.job.js';
import { startMaintenanceJobs } from './jobs/maintenance.job.js';
import { createSocketServer } from './socket/index.js';
import { notificationService } from './services/notification.service.js';
import { assistService } from './services/assist.service.js';
import { deviceService } from './services/device.service.js';
import { jobQueue } from './services/job-queue.service.js';
import { otaService } from './services/ota.service.js';

async function main(): Promise<void> {
  await prepareDatabase();
  const stale = await assistService.closeAll();
  if (stale) logger.info({ sessions: stale }, 'Ended remote assistance sessions left open by the previous run');
  await otaService.importBundledBuilds();
  const app = createApp();
  const httpServer = createServer(app);
  const sockets = createSocketServer(httpServer);
  const stopMaintenance = startMaintenanceJobs();
  const stopFleet = startFleetJobs();
  const stopNotifications = notificationService.start();
  // After every job type is defined above.
  const stopQueue = jobQueue.start();
  const stopJobs = async () => {
    stopNotifications();
    stopMaintenance();
    stopFleet();
    await stopQueue();
    await deviceService.flushPublished();
  };

  httpServer.listen(env.PORT, () => logger.info({ port: env.PORT, env: env.NODE_ENV, db: env.DB_CLIENT }, 'Hotel Launcher Enterprise API listening'));

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down');
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    await stopJobs();
    await sockets.close();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    await db.destroy();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  logger.fatal({ err }, 'Failed to start');
  process.exit(1);
});
