import request from 'supertest';
import type { Express } from 'express';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AuditIntegrity, CreatedApiKey, CurrentUser, Hotel, RecoveryCodes, Role, SecurityOverview, TwoFactorChallenge, TwoFactorSetup, TwoFactorStatus, User } from '@hle/shared';
import { db } from '../src/database/knex.js';
import { resealAll } from '../src/security/encrypted-columns.js';
import { isSealed, secretBox } from '../src/security/secret-box.js';
import { base32Encode, matchTotp, timeStep, totpCode } from '../src/security/totp.js';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let token: string;
let superAdminRole: Role;
const api = () => request(app);
const loginStep = (email: string, password: string) => api().post('/api/v1/auth/login').send({ email, password });
const codeStep = (challengeToken: string, code: string) => api().post('/api/v1/auth/login/two-factor').send({ challengeToken, code });

/** Turns on two-step sign-in for a signed-in user; returns the secret, recovery codes and the step used. */
async function enableTwoFactor(accessToken: string, password: string) {
  const setup = (await api().post('/api/v1/auth/two-factor/setup').set(auth(accessToken)).send({ password }).expect(200)).body as TwoFactorSetup;
  const step = timeStep();
  const codes = (await api().post('/api/v1/auth/two-factor/enable').set(auth(accessToken)).send({ code: totpCode(setup.secret, step) }).expect(200)).body as RecoveryCodes;
  return { secret: setup.secret, recoveryCodes: codes.recoveryCodes, step };
}

async function createUser(email: string, password: string, roleIds: string[] = [superAdminRole.id]) {
  return (await api().post('/api/v1/users').set(auth(token)).send({ email, fullName: email.split('@')[0], password, roleIds, allHotels: true, mustChangePassword: false }).expect(201)).body as User;
}

beforeAll(async () => {
  app = await setupApp();
  token = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  const roles = (await api().get('/api/v1/roles').set(auth(token)).expect(200)).body as Role[] | { data: Role[] };
  superAdminRole = (Array.isArray(roles) ? roles : roles.data).find((r) => r.key === 'super_admin')!;
});

describe('authenticator codes', () => {
  it('match the RFC 6238 test vectors', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(totpCode(secret, timeStep(59_000))).toBe('287082');
    expect(totpCode(secret, timeStep(1_111_111_109_000))).toBe('081804');
    expect(totpCode(secret, timeStep(2_000_000_000_000))).toBe('279037');
  });

  it('allow one step of clock drift and never the same step twice', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    const now = 1_111_111_109_000;
    const step = timeStep(now);
    expect(matchTotp(secret, totpCode(secret, step - 1), null, now)).toBe(step - 1);
    expect(matchTotp(secret, totpCode(secret, step + 1), null, now)).toBe(step + 1);
    expect(matchTotp(secret, totpCode(secret, step - 2), null, now)).toBeNull();
    expect(matchTotp(secret, totpCode(secret, step), step, now)).toBeNull();
  });
});

describe('two-step sign-in', () => {
  const email = 'mfa@hotel.test';
  const password = 'Mfa-Password-123';
  let secret: string;
  let recovery: string[];
  let lastStep: number;

  it('is set up with the password and a first code, and gives recovery codes once', async () => {
    await createUser(email, password);
    const t = (await login(app, email, password)).accessToken;
    await api().post('/api/v1/auth/two-factor/setup').set(auth(t)).send({ password: 'wrong-password' }).expect(422);
    const setup = (await api().post('/api/v1/auth/two-factor/setup').set(auth(t)).send({ password }).expect(200)).body as TwoFactorSetup;
    expect(setup.otpauthUrl).toMatch(/^otpauth:\/\/totp\/Hotel%20Launcher%3Amfa%40hotel\.test\?secret=[A-Z2-7]{32}&issuer=Hotel\+Launcher/);
    await api().post('/api/v1/auth/two-factor/enable').set(auth(t)).send({ code: '000000' === totpCode(setup.secret, timeStep()) ? '111111' : '000000' }).expect(422);
    lastStep = timeStep();
    const codes = (await api().post('/api/v1/auth/two-factor/enable').set(auth(t)).send({ code: totpCode(setup.secret, lastStep) }).expect(200)).body as RecoveryCodes;
    expect(codes.recoveryCodes).toHaveLength(10);
    expect(codes.recoveryCodes[0]).toMatch(/^[a-z2-7]{5}-[a-z2-7]{5}$/);
    secret = setup.secret;
    recovery = codes.recoveryCodes;

    const row = await db('users').where({ email }).first();
    expect(isSealed(row.totp_secret)).toBe(true);
    expect(row.totp_pending_secret).toBeNull();
    const status = (await api().get('/api/v1/auth/two-factor').set(auth(t)).expect(200)).body as TwoFactorStatus;
    expect(status).toMatchObject({ enabled: true, recoveryCodesLeft: 10, required: false });
    expect(((await api().get('/api/v1/auth/me').set(auth(t)).expect(200)).body as CurrentUser).twoFactorEnabled).toBe(true);
  });

  it('asks for a code after the password, and a code works once', async () => {
    const first = (await loginStep(email, password).expect(200)).body as TwoFactorChallenge;
    expect(first).toMatchObject({ twoFactorRequired: true });
    expect(first).not.toHaveProperty('accessToken');
    const code = totpCode(secret, lastStep + 1);
    const ok = await codeStep(first.challengeToken, code).expect(200);
    expect(ok.body.accessToken).toBeTruthy();
    expect(ok.headers['set-cookie']).toBeDefined();
    const again = (await loginStep(email, password).expect(200)).body as TwoFactorChallenge;
    expect((await codeStep(again.challengeToken, code).expect(401)).body.error.code).toBe('INVALID_CODE');
    const audit = await db('audit_logs').where({ action: 'auth.login', outcome: 'failure' }).orderBy('occurred_at', 'desc').first();
    expect((typeof audit.metadata === 'string' ? JSON.parse(audit.metadata) : audit.metadata).reason).toBe('bad_second_factor');
  });

  it('accepts each recovery code once', async () => {
    const c = (await loginStep(email, password).expect(200)).body as TwoFactorChallenge;
    await codeStep(c.challengeToken, recovery[0]!.toUpperCase().replace('-', ' ')).expect(200);
    const c2 = (await loginStep(email, password).expect(200)).body as TwoFactorChallenge;
    await codeStep(c2.challengeToken, recovery[0]!).expect(401);
    await db('users').where({ email }).update({ failed_login_attempts: 0 });
    expect(await db('audit_logs').where({ action: 'auth.recovery_code_used' }).first()).toBeTruthy();
  });

  it('refuses forged or stale challenges and locks after wrong codes', async () => {
    await codeStep('not-a-token', '123456').expect(401);
    const c = (await loginStep(email, password).expect(200)).body as TwoFactorChallenge;
    await db('users').where({ email }).update({ password_changed_at: new Date().toISOString() });
    expect((await codeStep(c.challengeToken, recovery[1]!).expect(401)).body.error.code).toBe('INVALID_CHALLENGE');

    const c3 = (await loginStep(email, password).expect(200)).body as TwoFactorChallenge;
    for (let i = 0; i < 3; i++) await codeStep(c3.challengeToken, 'aaaaa-aaaaa');
    expect((await codeStep(c3.challengeToken, recovery[1]!).expect(423)).body.error.code).toBeDefined();
    await db('users').where({ email }).update({ locked_until: null, failed_login_attempts: 0 });
  });

  it('can be turned off with the password, or reset by an administrator', async () => {
    const c = (await loginStep(email, password).expect(200)).body as TwoFactorChallenge;
    const t = ((await codeStep(c.challengeToken, recovery[2]!).expect(200)).body as { accessToken: string }).accessToken;
    const user = (await db('users').where({ email }).first()) as { id: string };
    const reset = (await api().post(`/api/v1/users/${user.id}/two-factor/reset`).set(auth(token)).expect(200)).body as User;
    expect(reset.twoFactorEnabled).toBe(false);
    await api().get('/api/v1/auth/me').set(auth(t)).expect(401);
    expect(await db('user_recovery_codes').where({ user_id: user.id })).toHaveLength(0);
    await api().post(`/api/v1/users/${user.id}/two-factor/reset`).set(auth(token)).expect(409);

    const t2 = (await login(app, email, password)).accessToken;
    await enableTwoFactor(t2, password);
    await api().post('/api/v1/auth/two-factor/disable').set(auth(t2)).send({ password: 'nope' }).expect(422);
    await api().post('/api/v1/auth/two-factor/disable').set(auth(t2)).send({ password }).expect(204);
    expect((await loginStep(email, password).expect(200)).body.accessToken).toBeTruthy();
  });
});

describe('two-step sign-in for everyone', () => {
  it('can only be required by someone who uses it, then holds back users until they set it up', async () => {
    const field = (await api().put('/api/v1/settings').set(auth(token)).send({ requireTwoFactor: true }).expect(422)).body.error.details[0].path;
    expect(field).toBe('requireTwoFactor');

    const user = await createUser('late@hotel.test', 'Late-Password-123');
    const userToken = (await login(app, 'late@hotel.test', 'Late-Password-123')).accessToken;
    const key = (await api().post('/api/v1/api-keys').set(auth(userToken)).send({ name: 'PMS', permissions: ['hotels.read'], allHotels: true, hotelIds: [], expiresInDays: 30 }).expect(201)).body as CreatedApiKey;

    const adminSecret = (await enableTwoFactor(token, ADMIN.password)).secret;
    expect(adminSecret).toBeTruthy();
    await api().put('/api/v1/settings').set(auth(token)).send({ requireTwoFactor: true }).expect(200);

    const blocked = await api().get('/api/v1/hotels').set(auth(userToken)).expect(403);
    expect(blocked.body.error.code).toBe('TWO_FACTOR_SETUP_REQUIRED');
    const me = (await api().get('/api/v1/auth/me').set(auth(userToken)).expect(200)).body as CurrentUser;
    expect(me.mustSetUpTwoFactor).toBe(true);
    await api().get('/api/v1/hotels').set('x-api-key', key.secret).expect(200);
    await api().get('/api/v1/hotels').set(auth(token)).expect(200);

    await enableTwoFactor(userToken, 'Late-Password-123');
    await api().get('/api/v1/hotels').set(auth(userToken)).expect(200);
    await api().post('/api/v1/auth/two-factor/disable').set(auth(userToken)).send({ password: 'Late-Password-123' }).expect(403);
    expect(user.twoFactorEnabled).toBe(false);
    await api().put('/api/v1/settings').set(auth(token)).send({ requireTwoFactor: false }).expect(200);
  });
});

describe('encryption at rest', () => {
  it('seals with AES-GCM, detects tampering and leaves empty values alone', () => {
    const sealed = secretBox.seal('guest-wifi-2026');
    expect(sealed).toMatch(/^enc1:[0-9a-f]{8}:/);
    expect(sealed).not.toContain('guest-wifi');
    expect(secretBox.seal('guest-wifi-2026')).not.toBe(sealed);
    expect(secretBox.open(sealed)).toBe('guest-wifi-2026');
    expect(secretBox.seal('')).toBe('');
    expect(secretBox.open('written-before-encryption')).toBe('written-before-encryption');
    const body = sealed.split(':')[2]!;
    const flipped = `${sealed.slice(0, sealed.length - body.length)}${body.slice(0, -2)}${body.endsWith('A') ? 'B' : 'A'}${body.slice(-1)}`;
    expect(() => secretBox.open(flipped)).toThrow(/could not be decrypted/);
    expect(() => secretBox.open('enc1:deadbeef:AAAA')).toThrow(/key this server does not have/);
  });

  it('stores Wi-Fi passwords and webhooks encrypted, and serves them in clear', async () => {
    const hotel = (await api().post('/api/v1/hotels').set(auth(token)).send({ code: 'SEC-A', name: 'Secure Hotel', timezone: 'UTC', wifiSsid: 'Guests', wifiPassword: 'sea-view-2026' }).expect(201)).body as Hotel;
    expect(hotel.wifiPassword).toBe('sea-view-2026');
    const row = await db('hotels').where({ id: hotel.id }).first();
    expect(isSealed(row.wifi_password)).toBe(true);
    const updated = (await api().patch(`/api/v1/hotels/${hotel.id}`).set(auth(token)).send({ wifiPassword: 'new-pass-2027' }).expect(200)).body as Hotel;
    expect(updated.wifiPassword).toBe('new-pass-2027');
    const same = await api().patch(`/api/v1/hotels/${hotel.id}`).set(auth(token)).send({ wifiPassword: 'new-pass-2027' }).expect(200);
    expect(same.body.wifiPassword).toBe('new-pass-2027');
    expect(await db('audit_logs').where({ action: 'hotel.update', entity_id: hotel.id })).toHaveLength(1);

    const channel = (await api().post('/api/v1/monitoring/notifications/channels').set(auth(token)).send({ name: 'Ops', kind: 'webhook', url: 'https://hooks.example.com/T000/B000/XXXX', minSeverity: 'warning', hotelIds: [hotel.id], notifyResolved: true, enabled: true }).expect(201)).body as { id: string; url: string; secret: string };
    expect(channel.url).toBe('https://hooks.example.com/T000/B000/XXXX');
    const stored = await db('notification_channels').where({ id: channel.id }).first();
    expect(isSealed(stored.url) && isSealed(stored.secret)).toBe(true);
    expect(secretBox.open(stored.secret)).toBe(channel.secret);
  });

  it('encrypts values left in plain text', async () => {
    const hotel = await db('hotels').where({ code: 'SEC-A' }).first();
    await db('hotels').where({ id: hotel.id }).update({ wifi_password: 'plain-old' });
    const result = await resealAll(db);
    expect(result.resealed).toBeGreaterThanOrEqual(1);
    const row = await db('hotels').where({ id: hotel.id }).first();
    expect(isSealed(row.wifi_password)).toBe(true);
    expect(secretBox.open(row.wifi_password)).toBe('plain-old');
    expect((await resealAll(db)).resealed).toBe(0);
  });
});

describe('tamper-evident audit log', () => {
  const integrity = async () => (await api().get('/api/v1/audit-logs/integrity').set(auth(token)).expect(200)).body as AuditIntegrity;

  it('chains every entry and finds nothing wrong', async () => {
    const result = await integrity();
    expect(result.ok).toBe(true);
    expect(result.pending).toBe(0);
    expect(result.sealed).toBeGreaterThan(20);
    expect(result.head?.hash).toMatch(/^[0-9a-f]{64}$/);
    const rows = await db('audit_logs').orderBy('seq', 'asc').limit(3);
    expect(rows.map((r) => Number(r.seq))).toEqual([1, 2, 3]);
    expect(rows[1].prev_hash).toBe(rows[0].hash);
  });

  it('notices an edited entry', async () => {
    const victim = await db('audit_logs').where('seq', 5).first();
    await db('audit_logs').where('id', victim.id).update({ actor_email: 'someone-else@hotel.test' });
    const result = await integrity();
    expect(result.ok).toBe(false);
    expect(result.brokenAt).toMatchObject({ seq: 5, id: victim.id, reason: 'changed' });
    await db('audit_logs').where('id', victim.id).update({ actor_email: victim.actor_email });
    expect((await integrity()).ok).toBe(true);
  });

  it('notices a removed entry, and survives a deleted user', async () => {
    const victim = await db('audit_logs').where('seq', 7).first();
    await db('audit_logs').where('id', victim.id).delete();
    const result = await integrity();
    expect(result.brokenAt).toMatchObject({ seq: 8, reason: 'missing_before' });
    await db('audit_logs').insert(victim);

    const doomed = await createUser('doomed@hotel.test', 'Doomed-Account-77');
    await api().delete(`/api/v1/users/${doomed.id}`).set(auth(token)).expect(204);
    expect((await integrity()).ok).toBe(true);
  });

  it('purges old entries from the start of the chain only', async () => {
    const { AuditLogRepository } = await import('../src/repositories/audit-log.repository.js');
    await db('audit_logs').where('seq', '<=', 3).update({ occurred_at: new Date(Date.now() - 400 * 86_400_000).toISOString() });
    // Sealed late with an old time: must wait for its neighbours.
    await db('audit_logs').where('seq', 10).update({ occurred_at: new Date(Date.now() - 400 * 86_400_000).toISOString() });
    // The edits above changed hashed content; this test is about what purge removes.
    expect(await new AuditLogRepository().purgeOlderThan(365)).toBe(3);
    expect(await db('audit_logs').where('seq', 10).first()).toBeTruthy();
    expect(Number((await db('audit_logs').min({ seq: 'seq' }).first())?.seq)).toBe(4);
  });
});

describe('security overview', () => {
  it('reports checks, sign-ins and encryption', async () => {
    const o = (await api().get('/api/v1/security').set(auth(token)).expect(200)).body as SecurityOverview;
    expect(o.checks.map((c) => c.id)).toEqual(expect.arrayContaining(['https', 'cookies', 'cors', 'jwt', 'encryption', 'two_factor', 'audit', 'backups', 'api_keys']));
    expect(o.checks.find((c) => c.id === 'https')!.status).toBe('warning');
    // The test suite's key contains the word "secret": exactly what the check is for.
    expect(o.checks.find((c) => c.id === 'jwt')!.status).toBe('problem');
    expect(o.checks.find((c) => c.id === 'audit')!.status).toBe('problem');
    expect(o.encryption).toMatchObject({ source: 'derived', plain: 0, unreadable: 0 });
    expect(o.encryption.encrypted).toBeGreaterThanOrEqual(3);
    expect(o.signIns.failed24h).toBeGreaterThan(0);
    expect(o.signIns.lockouts24h).toBeGreaterThanOrEqual(1);
    expect(o.users.withTwoFactor).toBeGreaterThanOrEqual(2);
    expect(o.sessions.active).toBeGreaterThan(0);
  });

  it('refuses common passwords', async () => {
    for (const password of ['Password2026!', 'Welcome@2025', 'P@ssw0rd-1234', 'Hotel#123456789']) {
      const res = await api().post('/api/v1/users').set(auth(token)).send({ email: `c${password.length}${password[0]}@hotel.test`, fullName: 'Common', password }).expect(422);
      expect(JSON.stringify(res.body)).toContain('too easy to guess');
    }
  });
});
