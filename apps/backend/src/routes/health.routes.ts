import { Router } from 'express';
import { appRevision, appVersion } from '../config/version.js';
import { db } from '../database/knex.js';

export const healthRouter = Router();
const startedAt = new Date();

/** Liveness: the process is up. */
healthRouter.get('/', (_req, res) => {
  res.json({ status: 'ok', uptimeSeconds: Math.round(process.uptime()), startedAt: startedAt.toISOString(), version: appVersion, revision: appRevision });
});

/** Readiness: dependencies answer. */
healthRouter.get('/ready', async (_req, res) => {
  const started = Date.now();
  try {
    await db.raw('select 1');
    res.json({ status: 'ready', checks: { database: { status: 'up', latencyMs: Date.now() - started } } });
  } catch {
    res.status(503).json({ status: 'unavailable', checks: { database: { status: 'down' } } });
  }
});
