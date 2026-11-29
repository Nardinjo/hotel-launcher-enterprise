import { gunzipSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import type { Express } from 'express';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ApiKey, Backup, CreatedApiKey, Hotel, PublicSettings, SettingsResponse, SystemInfo } from '@hle/shared';
import { db } from '../src/database/knex.js';
import { backupService } from '../src/services/backup.service.js';
import { settingsService } from '../src/services/settings.service.js';
import { nextBackupAt } from '../src/services/system.service.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let hotelA: Hotel;
let hotelB: Hotel;
const api = () => request(app);
const put = (body: object) => api().put('/api/v1/settings').set(auth(token)).send(body);

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  hotelA = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'ADM-A', name: 'Alpha Hotel', timezone: 'UTC' }).expect(201)).body as Hotel;
  hotelB = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'ADM-B', name: 'Beta Hotel', timezone: 'UTC' }).expect(201)).body as Hotel;
});

describe('system settings', () => {
  it('starts from the defaults and the environment', async () => {
    const res = (await api().get('/api/v1/settings').set(auth(token)).expect(200)).body as SettingsResponse;
    expect(res.settings).toMatchObject({ platformName: 'Hotel Launcher', passwordMinLength: 12, maxFailedLogins: 3, lockoutMinutes: 15, dailyBackup: true });
    expect(res.updatedAt).toBeNull();
    const pub = (await api().get('/api/v1/settings/public').expect(200)).body as PublicSettings;
    expect(pub).toEqual({ platformName: 'Hotel Launcher', supportEmail: '', supportPhone: '', passwordMinLength: 12 });
  });

  it('saves changes, records them and checks them', async () => {
    const res = (await put({ platformName: 'Grand Group TV', supportEmail: 'it@grand.example', passwordMinLength: 16, maxFailedLogins: 4 }).expect(200)).body as SettingsResponse;
    expect(res.settings).toMatchObject({ platformName: 'Grand Group TV', passwordMinLength: 16, maxFailedLogins: 4 });
    expect(res.updatedBy).toBe(ADMIN.email);
    const entry = await db('audit_logs').where('action', 'settings.update').first();
    expect(JSON.parse(typeof entry.metadata === 'string' ? entry.metadata : JSON.stringify(entry.metadata)).changes.passwordMinLength).toEqual({ from: 12, to: 16 });
    expect((await api().get('/api/v1/settings/public').expect(200)).body.platformName).toBe('Grand Group TV');

    await put({ auditRetentionDays: 30 }).expect(422);
    await put({ sessionDays: 0 }).expect(422);
    await put({ supportEmail: 'not an email' }).expect(422);
    await put({ unknown: 1 }).expect(422);
  });

  it('applies the password length and sign-in rules', async () => {
    await api().post('/api/v1/users').set(auth(token)).send({ email: 'short@hotel.test', fullName: 'Short', password: 'Abcdefgh1234' }).expect(422);
    await api().post('/api/v1/users').set(auth(token)).send({ email: 'long@hotel.test', fullName: 'Long', password: 'Abcdefgh12345678' }).expect(201);
    // Four attempts now lock the account, not three as the environment says.
    for (let i = 0; i < 3; i++) await api().post('/api/v1/auth/login').send({ email: 'long@hotel.test', password: 'wrong-password' }).expect(401);
    expect((await db('users').where('email', 'long@hotel.test').first()).locked_until).toBeNull();
    await api().post('/api/v1/auth/login').send({ email: 'long@hotel.test', password: 'wrong-password' }).expect(401);
    expect((await db('users').where('email', 'long@hotel.test').first()).locked_until).not.toBeNull();

    await put({ sessionDays: 2 }).expect(200);
    const session = await login(app, ADMIN.email, ADMIN.password);
    const row = await db('refresh_tokens').orderBy('created_at', 'desc').first();
    const days = (Date.parse(String(row.expires_at instanceof Date ? row.expires_at.toISOString() : row.expires_at)) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(1.9);
    expect(days).toBeLessThan(2.1);
    expect(session.accessToken).toBeTruthy();
  });
});

describe('API keys', () => {
  let created: CreatedApiKey;
  const withKey = (r: request.Test, key = created.secret) => r.set('X-API-Key', key);

  it('creates a key shown once, limited to its hotels and permissions', async () => {
    created = (await api().post('/api/v1/api-keys').set(auth(token))
      .send({ name: 'PMS integration', permissions: ['hotels.read', 'rooms.read', 'rooms.create'], allHotels: false, hotelIds: [hotelA.id], expiresInDays: 90 })
      .expect(201)).body as CreatedApiKey;
    expect(created.secret).toMatch(/^hle_[a-z2-9]{8}_[A-Za-z0-9_-]{43}$/);
    expect(created.secret.startsWith(created.apiKey.prefix)).toBe(true);
    expect(created.apiKey).toMatchObject({ name: 'PMS integration', status: 'active', allHotels: false, hotels: [{ id: hotelA.id, name: 'Alpha Hotel' }] });
    const list = (await api().get('/api/v1/api-keys').set(auth(token)).expect(200)).body as ApiKey[];
    expect(JSON.stringify(list)).not.toContain(created.secret.slice(13));

    const hotels = (await withKey(api().get('/api/v1/hotels')).expect(200)).body.data as Hotel[];
    expect(hotels.map((h) => h.id)).toEqual([hotelA.id]);
    await withKey(api().get(`/api/v1/hotels/${hotelB.id}`)).expect(404);
    await withKey(api().post('/api/v1/hotels').send({ code: 'KEY-X', name: 'Nope', timezone: 'UTC' })).expect(403);
    await withKey(api().get('/api/v1/auth/me')).expect(401);
  });

  it('names the key in the audit log of what it does', async () => {
    await withKey(api().post(`/api/v1/hotels/${hotelA.id}/rooms`).send({ number: '701', floor: '7' })).expect(201);
    const entry = await db('audit_logs').where('action', 'room.create').orderBy('occurred_at', 'desc').first();
    const metadata = typeof entry.metadata === 'string' ? JSON.parse(entry.metadata) : entry.metadata;
    expect(metadata.apiKey).toEqual({ id: created.apiKey.id, name: 'PMS integration', prefix: created.apiKey.prefix });
    expect(entry.actor_email).toBe(ADMIN.email);
    const key = ((await api().get('/api/v1/api-keys').set(auth(token))).body as ApiKey[]).find((k) => k.id === created.apiKey.id)!;
    expect(key.lastUsedAt).not.toBeNull();
  });

  it('refuses permissions keys may not have, or that the creator lacks', async () => {
    const make = (permissions: string[]) => api().post('/api/v1/api-keys').set(auth(token)).send({ name: 'x', permissions, allHotels: true, hotelIds: [], expiresInDays: null });
    await make(['apikeys.manage']).expect(422);
    await make(['users.create']).expect(422);
    await make(['nonsense.read']).expect(422);
    await api().post('/api/v1/api-keys').set(auth(token)).send({ name: 'x', permissions: ['hotels.read'], allHotels: false, hotelIds: [], expiresInDays: null }).expect(422);
  });

  it('stops working when revoked or expired, and for wrong keys', async () => {
    await withKey(api().get('/api/v1/hotels'), created.secret.slice(0, -1) + (created.secret.endsWith('A') ? 'B' : 'A')).expect(401);
    await withKey(api().get('/api/v1/hotels'), 'hle_nope').expect(401);
    const other = (await api().post('/api/v1/api-keys').set(auth(token)).send({ name: 'BI', permissions: ['hotels.read'], allHotels: true, hotelIds: [], expiresInDays: 30 }).expect(201)).body as CreatedApiKey;
    await withKey(api().get('/api/v1/hotels'), other.secret).expect(200);
    await db('api_keys').where('id', other.apiKey.id).update({ expires_at: new Date(Date.now() - 1000).toISOString() });
    await withKey(api().get('/api/v1/hotels'), other.secret).expect(401);

    const revoked = (await api().post(`/api/v1/api-keys/${created.apiKey.id}/revoke`).set(auth(token)).expect(200)).body as ApiKey;
    expect(revoked.status).toBe('revoked');
    await withKey(api().get('/api/v1/hotels')).expect(401);
    await api().post(`/api/v1/api-keys/${created.apiKey.id}/revoke`).set(auth(token)).expect(409);
  });
});

describe('backups', () => {
  let first: Backup;

  it('writes every table to a gzipped file that can be downloaded', async () => {
    first = (await api().post('/api/v1/backups').set(auth(token)).send({ note: 'Before changes' }).expect(201)).body as Backup;
    expect(first).toMatchObject({ kind: 'manual', note: 'Before changes', restorable: true, createdBy: ADMIN.email });
    expect(first.tables).toBeGreaterThan(40);
    expect(first.rows).toBeGreaterThan(10);
    const res = await api().get(`/api/v1/backups/${first.id}/download`).set(auth(token)).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(await db('audit_logs').where({ action: 'backup.download', entity_id: first.id }).first()).toBeTruthy();
    const lines = gunzipSync(res.body as Buffer).toString('utf8').trim().split('\n');
    expect(JSON.parse(lines[0]!)).toMatchObject({ format: 'hle-backup', version: 1 });
    expect(JSON.parse(lines.at(-1)!)).toEqual({ end: true, rows: first.rows });
    writeFileSync(path.join(tmpdir(), 'hle-test-backup.jsonl.gz'), res.body as Buffer);
  });

  it('restores the data as it was, after a safety backup', async () => {
    await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'ADM-C', name: 'Made after the backup', timezone: 'UTC' }).expect(201);
    await api().delete(`/api/v1/hotels/${hotelB.id}`).set(auth(token)).expect(204);
    const res = (await api().post(`/api/v1/backups/${first.id}/restore`).set(auth(token)).expect(200)).body as { restored: Backup; safety: Backup };
    expect(res.safety.kind).toBe('pre_restore');
    const names = (await db('hotels').select('name')).map((h) => h.name).sort();
    expect(names).toEqual(['Alpha Hotel', 'Beta Hotel']);
    expect(await db('audit_logs').where('action', 'backup.restore').first()).toBeTruthy();
    // The settings of the backup are back, and the backups list survived.
    expect((await settingsService.current()).platformName).toBe('Grand Group TV');
    expect(((await api().get('/api/v1/backups').set(auth(token)).expect(200)).body as Backup[]).length).toBe(2);
    // Undo with the safety backup: the hotel made later is back.
    await api().post(`/api/v1/backups/${res.safety.id}/restore`).set(auth(token)).expect(200);
    expect(await db('hotels').where('name', 'Made after the backup').first()).toBeTruthy();
  });

  it('accepts uploaded backups and refuses anything else', async () => {
    const up = (await api().post('/api/v1/backups/upload').set(auth(token)).attach('backup', path.join(tmpdir(), 'hle-test-backup.jsonl.gz')).expect(201)).body as Backup;
    expect(up).toMatchObject({ kind: 'uploaded', rows: first.rows, restorable: true });
    await api().post('/api/v1/backups/upload').set(auth(token)).attach('backup', Buffer.from('not a backup'), 'x.gz').expect(422);
  });

  it('refuses a restore from another version and can delete backups', async () => {
    await db('backups').where('id', first.id).update({ schema_version: '20250101000001_old' });
    const listed = ((await api().get('/api/v1/backups').set(auth(token))).body as Backup[]).find((b) => b.id === first.id)!;
    expect(listed.restorable).toBe(false);
    await api().post(`/api/v1/backups/${first.id}/restore`).set(auth(token)).expect(409);
    await api().delete(`/api/v1/backups/${first.id}`).set(auth(token)).expect(204);
    await api().get(`/api/v1/backups/${first.id}/download`).set(auth(token)).expect(404);
  });

  it('makes the daily backup once, at its hour, and keeps only the newest', async () => {
    const now = new Date();
    await settingsService.update({ ctx: { actorId: null as unknown as string, actorEmail: 'test', ipAddress: null, userAgent: null, requestId: null }, permissions: new Set(), hotelScope: { all: true } }, { backupHourUtc: now.getUTCHours(), backupsToKeep: 1, dailyBackup: true });
    expect(await backupService.runSchedule(new Date(now.getTime() + 3_600_000 * (now.getUTCHours() === 23 ? -1 : 1)))).toBeNull();
    const made = await backupService.runSchedule(now);
    expect(made?.kind).toBe('scheduled');
    expect(await backupService.runSchedule(now)).toBeNull();
    await db('backups').where('id', made!.id).update({ created_at: new Date(now.getTime() - 30 * 3_600_000).toISOString() });
    const next = await backupService.runSchedule(now);
    expect(next?.id).not.toBe(made!.id);
    const scheduled = await db('backups').where('kind', 'scheduled');
    expect(scheduled.map((b) => b.id)).toEqual([next!.id]);
  });
});

describe('system status', () => {
  it('reports versions, counts and storage', async () => {
    const info = (await api().get('/api/v1/system').set(auth(token)).expect(200)).body as SystemInfo;
    expect(info.database.migrations).toBeGreaterThanOrEqual(16);
    expect(info.database.schemaVersion).toBe('20261129000016_administration');
    expect(info.counts.hotels).toBeGreaterThanOrEqual(2);
    expect(info.storage.map((s) => s.label)).toEqual(['Media and signage', 'Apps and launcher builds', 'Backups']);
    expect(info.storage[2]!.files).toBeGreaterThan(0);
  });

  it('works out when the daily backup runs next', () => {
    const at = new Date('2026-11-29T10:30:00Z');
    expect(nextBackupAt(true, 2, at)).toBe('2026-11-30T02:00:00.000Z');
    expect(nextBackupAt(true, 11, at)).toBe('2026-11-29T11:00:00.000Z');
    expect(nextBackupAt(false, 2, at)).toBeNull();
  });
});
