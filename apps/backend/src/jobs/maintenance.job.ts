import { logger } from '../config/logger.js';
import { DEVICE_HISTORY_MAX_HOURS } from '@hle/shared';
import { CommandRepository } from '../repositories/command.repository.js';
import { DeviceHistoryRepository } from '../repositories/device-history.repository.js';
import { RefreshTokenRepository } from '../repositories/refresh-token.repository.js';
import { AuditLogRepository } from '../repositories/audit-log.repository.js';
import { analyticsService } from '../services/analytics.service.js';
import { backupService } from '../services/backup.service.js';
import { settingsService } from '../services/settings.service.js';
import { iptvService } from '../services/iptv.service.js';
import { notificationService } from '../services/notification.service.js';

const HOUR = 3_600_000;

/** Hourly clean-up of stale refresh tokens, past programmes, and history past the retention in System settings. */
export function startMaintenanceJobs(): () => void {
  const tokens = new RefreshTokenRepository();
  const history = new DeviceHistoryRepository();
  const run = async () => {
    try {
      const purged = await tokens.purge(7);
      if (purged) logger.info({ purged }, 'Purged stale refresh tokens');
    } catch (err) {
      logger.error({ err }, 'Refresh token purge failed');
    }
    try {
      const now = Date.now();
      // Connection events are kept longer than metric samples: they are small and explain outages.
      const eventDays = (await settingsService.current()).deviceEventRetentionDays;
      const removed = await history.purge(
        new Date(now - DEVICE_HISTORY_MAX_HOURS * HOUR).toISOString(),
        new Date(now - eventDays * 24 * HOUR).toISOString(),
      );
      const batches = await new CommandRepository().purge(new Date(now - eventDays * 24 * HOUR).toISOString());
      if (removed.samples || removed.events || batches) logger.info({ ...removed, commandBatches: batches }, 'Purged old device history');
    } catch (err) {
      logger.error({ err }, 'Device history purge failed');
    }
    try {
      const programmes = await iptvService.purgeProgrammes();
      if (programmes) logger.info({ programmes }, 'Purged past programme guide entries');
    } catch (err) {
      logger.error({ err }, 'Programme guide purge failed');
    }
    try {
      const made = await backupService.runSchedule();
      if (made) logger.info({ backup: made.fileName, rows: made.rows }, 'Daily backup made');
    } catch (err) {
      logger.error({ err }, 'Daily backup failed');
    }
    try {
      const auditDays = (await settingsService.current()).auditRetentionDays;
      const entries = auditDays > 0 ? await new AuditLogRepository().purgeOlderThan(auditDays) : 0;
      if (entries) logger.info({ entries }, 'Purged audit log entries past retention');
    } catch (err) {
      logger.error({ err }, 'Audit log purge failed');
    }
    try {
      const usage = await analyticsService.purge();
      if (usage) logger.info({ usage }, 'Purged usage analytics past retention');
    } catch (err) {
      logger.error({ err }, 'Usage analytics purge failed');
    }
    try {
      const deliveries = await notificationService.purge();
      if (deliveries) logger.info({ deliveries }, 'Purged old notification deliveries');
    } catch (err) {
      logger.error({ err }, 'Notification delivery purge failed');
    }
  };
  const timer = setInterval(run, HOUR);
  timer.unref();
  void run();
  return () => clearInterval(timer);
}
