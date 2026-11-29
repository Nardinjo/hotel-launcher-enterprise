import { logger } from '../config/logger.js';
import { DEVICE_HISTORY_MAX_HOURS, JOB_RETENTION_DAYS } from '@hle/shared';
import { jobQueue } from '../services/job-queue.service.js';
import { pruneImageVariants } from '../middleware/image-variants.js';
import { MEDIA_ROOT } from '../services/media.service.js';
import { CommandRepository } from '../repositories/command.repository.js';
import { DeviceHistoryRepository } from '../repositories/device-history.repository.js';
import { RefreshTokenRepository } from '../repositories/refresh-token.repository.js';
import { AuditLogRepository } from '../repositories/audit-log.repository.js';
import { analyticsService } from '../services/analytics.service.js';
import { pairingService } from '../services/pairing.service.js';
import { backupService } from '../services/backup.service.js';
import { settingsService } from '../services/settings.service.js';
import { iptvService } from '../services/iptv.service.js';
import { notificationService } from '../services/notification.service.js';
import { auditChainService } from '../services/audit-chain.service.js';

const HOUR = 3_600_000;

/** New audit entries join the hash chain within this time. */
const AUDIT_SEAL_INTERVAL_MS = 10_000;
/** How often the scheduler checks whether this hour's maintenance is queued. */
const SCHEDULE_INTERVAL_MS = 60_000;

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * HOUR).toISOString();

/**
 * Hourly clean-ups and the daily backup, as background jobs: each runs once an hour across all
 * server instances (a unique key per hour), retries on its own when it fails, and shows on the
 * System page.
 */
const MAINTENANCE: Record<string, () => Promise<Record<string, number> | null>> = {
  'cleanup.refresh_tokens': async () => ({ tokens: await new RefreshTokenRepository().purge(7) }),
  'cleanup.device_history': async () => {
    // Connection events are kept longer than metric samples: they are small and explain outages.
    const eventDays = (await settingsService.current()).deviceEventRetentionDays;
    const removed = await new DeviceHistoryRepository().purge(new Date(Date.now() - DEVICE_HISTORY_MAX_HOURS * HOUR).toISOString(), daysAgo(eventDays));
    const batches = await new CommandRepository().purge(daysAgo(eventDays));
    return { ...removed, commandBatches: batches };
  },
  'cleanup.programmes': async () => ({ programmes: await iptvService.purgeProgrammes() }),
  'backup.scheduled': async () => {
    const made = await backupService.runSchedule();
    return made ? { rows: made.rows } : null;
  },
  'cleanup.audit_log': async () => {
    const auditDays = (await settingsService.current()).auditRetentionDays;
    return { entries: auditDays > 0 ? await new AuditLogRepository().purgeOlderThan(auditDays) : 0 };
  },
  'cleanup.pending_devices': async () => ({ pendingTvs: await pairingService.purge() }),
  'cleanup.usage': async () => ({ usage: await analyticsService.purge() }),
  'cleanup.notifications': async () => ({ deliveries: await notificationService.purge() }),
  'cleanup.jobs': async () => ({ jobs: await jobQueue.purge(JOB_RETENTION_DAYS) }),
  'cleanup.image_variants': async () => ({ imageCopies: await pruneImageVariants(MEDIA_ROOT) }),
};

export function defineMaintenanceJobs(): void {
  for (const [type, task] of Object.entries(MAINTENANCE)) {
    jobQueue.define<Record<string, never>>(type, {
      maxAttempts: 3,
      retryDelayMs: () => 5 * 60_000,
      run: async () => {
        const result = await task();
        if (result && Object.values(result).some((n) => n > 0)) logger.info({ job: type, ...result }, 'Maintenance done');
      },
    });
  }
}

/** Queues this hour's maintenance, once across all server instances. */
export async function scheduleMaintenance(now = new Date()): Promise<number> {
  const hour = now.toISOString().slice(0, 13);
  let added = 0;
  for (const type of Object.keys(MAINTENANCE)) if (await jobQueue.enqueue(type, {}, { uniqueKey: `${type}:${hour}` })) added++;
  return added;
}

export function startMaintenanceJobs(): () => void {
  defineMaintenanceJobs();
  const schedule = async () => {
    try {
      await scheduleMaintenance();
    } catch (err) {
      logger.error({ err }, 'Scheduling maintenance failed');
    }
  };
  const seal = async () => {
    try {
      await auditChainService.sealPending();
    } catch (err) {
      logger.error({ err }, 'Sealing the audit log failed');
    }
  };
  const timer = setInterval(schedule, SCHEDULE_INTERVAL_MS);
  const sealTimer = setInterval(seal, AUDIT_SEAL_INTERVAL_MS);
  timer.unref();
  sealTimer.unref();
  void schedule();
  void seal();
  return () => {
    clearInterval(timer);
    clearInterval(sealTimer);
  };
}
