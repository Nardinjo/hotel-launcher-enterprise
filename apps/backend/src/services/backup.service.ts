import { eventBus } from '../realtime/event-bus.js';
import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { once } from 'node:events';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import type { Backup, BackupKind } from '@hle/shared';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { db, type DbOrTrx } from '../database/knex.js';
import { databaseClient, primaryKey, resetSequences, schemaVersion, tablesInDependencyOrder } from '../database/introspect.js';
import { BackupRepository, type BackupRow } from '../repositories/backup.repository.js';
import { AppError, Errors } from '../utils/errors.js';
import { toIsoRequired } from '../utils/time.js';
import { auditService } from './audit.service.js';
import { systemContext, type RequestContext } from './request-context.js';
import { settingsService } from './settings.service.js';
import type { Actor } from './user.service.js';
import { resealAll } from '../security/encrypted-columns.js';

export const BACKUP_FORMAT = 'hle-backup';
const FORMAT_VERSION = 1;
const PAGE = 1000;

/** First line of a backup file. */
interface BackupHeader {
  format: typeof BACKUP_FORMAT;
  version: number;
  createdAt: string;
  databaseClient: 'sqlite' | 'postgres';
  schemaVersion: string;
  tables: string[];
}

/** Then, per table, a line naming it and its columns, followed by one JSON array per row; last an end line. */
type BodyLine = { table: string; columns: string[] } | unknown[] | { end: true; rows: number };

/** JSON columns come back from PostgreSQL as objects; they go back in as JSON text. */
const dbValue = (v: unknown) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v);

const kindOf = (k: string): BackupKind => (k === 'scheduled' || k === 'pre_restore' || k === 'uploaded' ? k : 'manual');

/** Database backups as gzipped JSON lines, so they need no database tools and read the same on any server. */
export class BackupService {
  /** One backup or restore at a time in this process. */
  private busy: Promise<unknown> = Promise.resolve();

  constructor(private readonly repo = new BackupRepository()) {}

  dir(): string {
    return path.resolve(env.BACKUP_DIR);
  }

  private filePath(fileName: string): string {
    return path.join(this.dir(), path.basename(fileName));
  }

  private async toBackup(r: BackupRow, current?: { client: string; version: string }): Promise<Backup> {
    const here = current ?? { client: databaseClient(), version: (await schemaVersion(db)).version };
    return {
      id: r.id,
      fileName: r.file_name,
      kind: kindOf(r.kind),
      note: r.note,
      sizeBytes: Number(r.size_bytes),
      tables: r.tables,
      rows: Number(r.rows),
      databaseClient: r.database_client === 'postgres' ? 'postgres' : 'sqlite',
      schemaVersion: r.schema_version,
      restorable: r.database_client === here.client && r.schema_version === here.version,
      createdBy: r.created_by_email,
      createdAt: toIsoRequired(r.created_at),
    };
  }

  async list(): Promise<Backup[]> {
    const current = { client: databaseClient(), version: (await schemaVersion(db)).version };
    return Promise.all((await this.repo.list()).map((r) => this.toBackup(r, current)));
  }

  private async load(id: string): Promise<BackupRow> {
    const row = await this.repo.find(id);
    if (!row) throw Errors.notFound('Backup');
    return row;
  }

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.busy.then(work, work);
    this.busy = run.catch(() => undefined);
    return run;
  }

  /** Writes every table to a new backup file and lists it. */
  create(ctx: RequestContext, kind: BackupKind, note = ''): Promise<Backup> {
    return this.exclusive(() => this.write(ctx, kind, note));
  }

  private async write(ctx: RequestContext, kind: BackupKind, note: string): Promise<Backup> {
    await mkdir(this.dir(), { recursive: true });
    const createdAt = new Date();
    const fileName = `hle-backup-${createdAt.toISOString().replace(/[-:]/g, '').replace(/\..+/, '')}-${kind}-${randomUUID().slice(0, 8)}.jsonl.gz`;
    const target = this.filePath(fileName);
    const partial = `${target}.partial`;

    const gzip = createGzip();
    const done = pipeline(gzip, createWriteStream(partial));
    const put = async (line: unknown) => {
      if (!gzip.write(`${JSON.stringify(line)}\n`)) await once(gzip, 'drain');
    };

    let rows = 0;
    let header: BackupHeader;
    try {
      // One transaction, so the backup is a consistent snapshot even while TVs keep reporting.
      await db.transaction(async (trx) => {
        if (databaseClient() === 'postgres') await trx.raw('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
        const tables = await tablesInDependencyOrder(trx);
        header = { format: BACKUP_FORMAT, version: FORMAT_VERSION, createdAt: createdAt.toISOString(), databaseClient: databaseClient(), schemaVersion: (await schemaVersion(trx)).version, tables };
        await put(header);
        for (const table of tables) rows += await this.writeTable(trx, table, put);
      });
      await put({ end: true, rows });
      gzip.end();
      await done;
      await rename(partial, target);
    } catch (err) {
      gzip.destroy();
      await rm(partial, { force: true });
      throw err;
    }

    const row: BackupRow = {
      id: randomUUID(),
      file_name: fileName,
      kind,
      note,
      size_bytes: (await stat(target)).size,
      tables: header!.tables.length,
      rows,
      database_client: header!.databaseClient,
      schema_version: header!.schemaVersion,
      created_by_email: ctx.actorEmail,
      created_at: createdAt.toISOString(),
    };
    await this.repo.insert(row);
    await auditService.record(ctx, { action: 'backup.create', entityType: 'backup', entityId: row.id, metadata: { kind, fileName, rows, sizeBytes: row.size_bytes } });
    return this.toBackup(row);
  }

  private async writeTable(trx: DbOrTrx, table: string, put: (line: unknown) => Promise<void>): Promise<number> {
    const key = await primaryKey(trx, table);
    let columns: string[] | null = null;
    let count = 0;
    for (let offset = 0; ; offset += PAGE) {
      const q = trx(table).select('*').limit(PAGE).offset(offset);
      for (const k of key) q.orderBy(k);
      const page: Record<string, unknown>[] = await q;
      if (!columns) {
        columns = page[0] ? Object.keys(page[0]) : [];
        await put({ table, columns });
      }
      for (const r of page) await put(columns.map((c) => r[c] ?? null));
      count += page.length;
      if (page.length < PAGE) return count;
    }
  }

  /** Reads a backup file line by line; throws a 422 for anything that is not a complete backup. */
  private async *read(file: string): AsyncGenerator<{ header: BackupHeader } | { table: string; columns: string[] } | { row: unknown[] } | { end: number }> {
    const bad = (why: string) => new AppError(422, 'INVALID_BACKUP', `This is not a usable backup file: ${why}`);
    const lines = createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity });
    let first = true;
    let ended = false;
    try {
      for await (const text of lines) {
        if (!text) continue;
        let line: BackupHeader | BodyLine;
        try {
          line = JSON.parse(text) as BackupHeader | BodyLine;
        } catch {
          throw bad('a line is not valid JSON');
        }
        if (first) {
          const h = line as BackupHeader;
          if (h?.format !== BACKUP_FORMAT || h.version !== FORMAT_VERSION || !Array.isArray(h.tables)) throw bad('it was not made by Hotel Launcher Enterprise');
          first = false;
          yield { header: h };
        } else if (Array.isArray(line)) yield { row: line };
        else if ('end' in (line as object)) {
          ended = true;
          yield { end: (line as { rows: number }).rows };
        } else if (typeof (line as { table?: unknown }).table === 'string' && Array.isArray((line as { columns?: unknown }).columns)) {
          yield line as { table: string; columns: string[] };
        } else throw bad('a line has an unknown shape');
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw bad('it is damaged or not gzipped');
    }
    if (first) throw bad('it is empty');
    if (!ended) throw bad('it is cut short');
  }

  /** Header and totals of a file, after reading it to the end. */
  private async inspect(file: string): Promise<{ header: BackupHeader; tables: number; rows: number }> {
    let header: BackupHeader | null = null;
    let rows = 0;
    let tables = 0;
    for await (const item of this.read(file)) {
      if ('header' in item) header = item.header;
      else if ('table' in item) tables++;
      else if ('row' in item) rows++;
      else if ('end' in item && item.end !== rows) throw new AppError(422, 'INVALID_BACKUP', 'This is not a usable backup file: its row count does not match');
    }
    return { header: header!, tables, rows };
  }

  /** Adds an uploaded backup file (from another server, or kept off-site) to the list. */
  async upload(actor: Actor, tempPath: string, originalName: string, note: string): Promise<Backup> {
    try {
      const { header, tables, rows } = await this.inspect(tempPath);
      await mkdir(this.dir(), { recursive: true });
      const fileName = `hle-backup-${new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '')}-uploaded-${randomUUID().slice(0, 8)}.jsonl.gz`;
      await rename(tempPath, this.filePath(fileName));
      const row: BackupRow = {
        id: randomUUID(),
        file_name: fileName,
        kind: 'uploaded',
        note: note || `Uploaded ${path.basename(originalName).slice(0, 120)}`,
        size_bytes: (await stat(this.filePath(fileName))).size,
        tables,
        rows,
        database_client: header.databaseClient,
        schema_version: header.schemaVersion,
        created_by_email: actor.ctx.actorEmail,
        created_at: header.createdAt,
      };
      await this.repo.insert(row);
      await auditService.record(actor.ctx, { action: 'backup.upload', entityType: 'backup', entityId: row.id, metadata: { fileName, originalName, rows } });
      return this.toBackup(row);
    } finally {
      await rm(tempPath, { force: true });
    }
  }

  /** A backup holds every password and TV secret hash, so each download is recorded. */
  async file(actor: Actor, id: string): Promise<{ path: string; fileName: string }> {
    const row = await this.load(id);
    await auditService.record(actor.ctx, { action: 'backup.download', entityType: 'backup', entityId: id, metadata: { fileName: row.file_name } });
    return { path: this.filePath(row.file_name), fileName: row.file_name };
  }

  async remove(actor: Actor, id: string): Promise<void> {
    const row = await this.load(id);
    await this.repo.delete(id);
    await rm(this.filePath(row.file_name), { force: true });
    await auditService.record(actor.ctx, { action: 'backup.delete', entityType: 'backup', entityId: id, metadata: { fileName: row.file_name } });
  }

  /**
   * Replaces every table with the backup's contents, in one transaction. A safety backup of the
   * current data is made first. Signed-in sessions are those of the backup, so people may have to
   * sign in again.
   */
  restore(actor: Actor, id: string): Promise<{ restored: Backup; safety: Backup }> {
    return this.exclusive(async () => {
      const row = await this.load(id);
      const backup = await this.toBackup(row);
      if (!backup.restorable) {
        throw Errors.conflict(
          backup.databaseClient !== databaseClient()
            ? `This backup is from a ${backup.databaseClient === 'postgres' ? 'PostgreSQL' : 'SQLite'} database; this server uses ${databaseClient() === 'postgres' ? 'PostgreSQL' : 'SQLite'}`
            : 'This backup was made by a different version of the platform; restore it on a server at that version',
        );
      }
      const file = this.filePath(row.file_name);
      await this.inspect(file);
      const safety = await this.write(actor.ctx, 'pre_restore', `Before restoring ${row.file_name}`);

      const started = Date.now();
      let rows = 0;
      await db.transaction(async (trx) => {
        const order = await tablesInDependencyOrder(trx);
        for (const t of [...order].reverse()) await trx(t).delete();
        let table = '';
        let columns: string[] = [];
        let batch: Record<string, unknown>[] = [];
        const flush = async () => {
          if (batch.length) await trx(table).insert(batch);
          batch = [];
        };
        const perInsert = () => Math.max(1, Math.floor(900 / Math.max(1, columns.length)));
        for await (const item of this.read(file)) {
          if ('table' in item) {
            await flush();
            if (!order.includes(item.table)) throw new AppError(422, 'INVALID_BACKUP', `The backup has a table this server does not know: ${item.table}`);
            table = item.table;
            columns = item.columns;
          } else if ('row' in item) {
            batch.push(Object.fromEntries(columns.map((c, i) => [c, dbValue(item.row[i])])));
            rows++;
            if (batch.length >= perInsert()) await flush();
          }
        }
        await flush();
        await resetSequences(trx, order);
        // A backup taken before a key rotation holds values sealed with the old key.
        await resealAll(trx);
      });
      settingsService.invalidate();
      eventBus.emit('device.config_changed', {});
      logger.warn({ backup: row.file_name, rows, ms: Date.now() - started }, 'Database restored from backup');
      // Recorded after the restore, so the entry is in the restored audit log; the user who restored
      // may not exist in that copy of the data, so then only their email is kept.
      const stillThere = await db('users').where('id', actor.ctx.actorId).first('id');
      await auditService.record(actor.ctx, { action: 'backup.restore', entityType: 'backup', entityId: id, ...(stillThere ? {} : { actorId: null }), metadata: { fileName: row.file_name, rows, safetyBackupId: safety.id } });
      return { restored: backup, safety };
    });
  }

  /**
   * The daily backup, run by the hourly maintenance job: at the configured UTC hour, once a day,
   * then old scheduled backups beyond the number to keep are deleted.
   */
  async runSchedule(now = new Date()): Promise<Backup | null> {
    const s = await settingsService.current();
    if (!s.dailyBackup || now.getUTCHours() !== s.backupHourUtc) return null;
    const last = await this.repo.latest('scheduled');
    if (last && now.getTime() - Date.parse(toIsoRequired(last.created_at)) < 20 * 3_600_000) return null;
    const made = await this.create(systemContext, 'scheduled', 'Daily backup');
    for (const old of await this.repo.scheduledBeyond(s.backupsToKeep)) {
      await this.repo.delete(old.id);
      await rm(this.filePath(old.file_name), { force: true });
    }
    return made;
  }

  async summary(): Promise<{ count: number; lastAt: string | null; lastScheduledAt: string | null }> {
    const [count, last, scheduled] = await Promise.all([this.repo.count(), this.repo.latest(), this.repo.latest('scheduled')]);
    return { count, lastAt: last ? toIsoRequired(last.created_at) : null, lastScheduledAt: scheduled ? toIsoRequired(scheduled.created_at) : null };
  }
}
export const backupService = new BackupService();
