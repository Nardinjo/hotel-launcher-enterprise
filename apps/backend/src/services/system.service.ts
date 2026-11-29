import { appVersion } from '../config/version.js';
import { jobQueue } from './job-queue.service.js';
import { realtimeStats } from '../realtime/stats.js';
import { readdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { SystemInfo } from '@hle/shared';
import { env } from '../config/env.js';
import { db } from '../database/knex.js';
import { databaseClient, schemaVersion, tableNames } from '../database/introspect.js';
import { apiKeyService } from './api-key.service.js';
import { backupService } from './backup.service.js';
import { settingsService } from './settings.service.js';

const startedAt = new Date(Date.now() - process.uptime() * 1000);

async function count(table: string, where?: (q: ReturnType<typeof db>) => void): Promise<number> {
  const q = db(table);
  where?.(q);
  const row = await q.count<{ n: number | string }[]>({ n: '*' }).first();
  return Number(row?.n ?? 0);
}

/** Total size and number of files under a folder; a missing folder is empty. */
async function folderSize(dir: string): Promise<{ bytes: number; files: number }> {
  let bytes = 0;
  let files = 0;
  let entries: string[];
  try {
    entries = await readdir(dir, { recursive: true });
  } catch {
    return { bytes, files };
  }
  for (const e of entries) {
    const s = await stat(path.join(dir, e)).catch(() => null);
    if (s?.isFile()) {
      bytes += s.size;
      files++;
    }
  }
  return { bytes, files };
}

/** When the daily backup runs next, or null when it is off. */
export function nextBackupAt(enabled: boolean, hourUtc: number, now = new Date()): string | null {
  if (!enabled) return null;
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), hourUtc));
  if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString();
}

export const systemService = {
  async info(): Promise<SystemInfo> {
    const now = new Date();
    const nowIso = now.toISOString();
    const tables = await tableNames(db);
    const rowCounts = await Promise.all(tables.map((t) => count(t)));
    const settings = await settingsService.current();
    const [version, hotels, rooms, tvs, tvsOnline, users, activeUsers, sessionRow, activeApiKeys, backups, jobs] = await Promise.all([
      schemaVersion(db),
      count('hotels'),
      count('rooms'),
      count('devices'),
      count('devices', (q) => q.whereIn('status', ['online', 'warning'])),
      count('users'),
      count('users', (q) => q.where('status', 'active')),
      db('refresh_tokens').whereNull('revoked_at').andWhere('expires_at', '>', nowIso).countDistinct<{ n: number | string }[]>({ n: 'family_id' }).first(),
      apiKeyService.activeCount(),
      backupService.summary(),
      jobQueue.summary(),
    ]);
    const folders = [
      { label: 'Media and signage', path: path.resolve(env.MEDIA_DIR) },
      { label: 'Apps and launcher builds', path: path.resolve(env.APP_STORAGE_DIR) },
      { label: 'Backups', path: backupService.dir() },
    ];
    return {
      version: appVersion,
      nodeVersion: process.version,
      platform: `${os.type()} ${os.release()} (${os.arch()})`,
      startedAt: startedAt.toISOString(),
      serverTime: nowIso,
      database: { client: databaseClient(), schemaVersion: version.version, migrations: version.migrations, tables: tables.length, rows: rowCounts.reduce((a, b) => a + b, 0) },
      counts: { hotels, rooms, tvs, tvsOnline, users, activeUsers, activeSessions: Number(sessionRow?.n ?? 0), activeApiKeys },
      storage: await Promise.all(folders.map(async (f) => ({ ...f, ...(await folderSize(f.path)) }))),
      backups: { ...backups, dailyBackup: settings.dailyBackup, nextScheduledAt: nextBackupAt(settings.dailyBackup, settings.backupHourUtc, now) },
      jobs,
      realtime: { tvsConnected: realtimeStats.snapshot().deviceClients, adminClients: realtimeStats.adminClients },
    };
  },
};
