import { logger } from '../config/logger.js';
import { RefreshTokenRepository } from '../repositories/refresh-token.repository.js';

const HOUR = 3_600_000;

/** Periodically removes refresh tokens that expired or were revoked over a week ago. */
export function startMaintenanceJobs(): () => void {
  const tokens = new RefreshTokenRepository();
  const run = async () => {
    try {
      const purged = await tokens.purge(7);
      if (purged) logger.info({ purged }, 'Purged stale refresh tokens');
    } catch (err) {
      logger.error({ err }, 'Refresh token purge failed');
    }
  };
  const timer = setInterval(run, HOUR);
  timer.unref();
  void run();
  return () => clearInterval(timer);
}
