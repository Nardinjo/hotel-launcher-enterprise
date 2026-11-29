import request from 'supertest';
import type { Express } from 'express';
import { beforeAll, describe, expect, it } from 'vitest';
import { ADMIN, auth, cookieValue, login, setupApp } from './helpers.js';

let app: Express;

beforeAll(async () => {
  app = await setupApp();
});

describe('health', () => {
  it('reports liveness and readiness', async () => {
    expect((await request(app).get('/api/v1/health')).body.status).toBe('ok');
    const ready = await request(app).get('/api/v1/health/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.checks.database.status).toBe('up');
  });
});

describe('login', () => {
  it('returns an access token, the user with permissions, and secure session cookies', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'ADMIN@hotel.test ', password: ADMIN.password });
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toMatch(/^ey/);
    expect(res.body.user.email).toBe(ADMIN.email);
    expect(res.body.user.permissions).toContain('users.create');
    expect(res.body.user.roles[0].key).toBe('super_admin');
    const cookies = res.headers['set-cookie'] as unknown as string[];
    const rt = cookies.find((c) => c.startsWith('hle_rt='))!;
    expect(rt).toMatch(/HttpOnly/);
    expect(rt).toMatch(/SameSite=Strict/);
    expect(rt).toMatch(/Path=\/api\/v1\/auth/);
    expect(cookies.find((c) => c.startsWith('hle_csrf='))).not.toMatch(/HttpOnly/);
  });

  it('rejects bad credentials with the same error for unknown emails and wrong passwords', async () => {
    const a = await request(app).post('/api/v1/auth/login').send({ email: ADMIN.email, password: 'wrong-Password-1' });
    const b = await request(app).post('/api/v1/auth/login').send({ email: 'nobody@hotel.test', password: 'wrong-Password-1' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(b.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(a.body.error.message).toBe(b.body.error.message);
  });

  it('validates the body', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'x' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
  });

  it('locks the account after repeated failures and an admin can unlock it', async () => {
    const admin = await login(app, ADMIN.email, ADMIN.password);
    const role = (await request(app).get('/api/v1/roles').set(auth(admin.accessToken))).body.data.find((r: { key: string }) => r.key === 'viewer');
    const created = await request(app)
      .post('/api/v1/users')
      .set(auth(admin.accessToken))
      .send({ email: 'lockme@hotel.test', fullName: 'Lock Me', password: 'Correct-Horse-1', roleIds: [role.id], mustChangePassword: false });
    expect(created.status).toBe(201);

    for (let i = 0; i < 3; i++) {
      await request(app).post('/api/v1/auth/login').send({ email: 'lockme@hotel.test', password: 'Wrong-Password-1' });
    }
    const locked = await request(app).post('/api/v1/auth/login').send({ email: 'lockme@hotel.test', password: 'Correct-Horse-1' });
    expect(locked.status).toBe(423);
    expect(locked.body.error.code).toBe('ACCOUNT_LOCKED');

    const user = await request(app).get(`/api/v1/users/${created.body.id}`).set(auth(admin.accessToken));
    expect(user.body.status).toBe('locked');

    const unlocked = await request(app).post(`/api/v1/users/${created.body.id}/unlock`).set(auth(admin.accessToken));
    expect(unlocked.body.status).toBe('active');
    expect((await request(app).post('/api/v1/auth/login').send({ email: 'lockme@hotel.test', password: 'Correct-Horse-1' })).status).toBe(200);

    const audit = await request(app).get('/api/v1/audit-logs').query({ action: 'auth.account_locked' }).set(auth(admin.accessToken));
    expect(audit.body.data.some((e: { entityId: string }) => e.entityId === created.body.id)).toBe(true);
  });
});

describe('access tokens', () => {
  it('protects endpoints', async () => {
    expect((await request(app).get('/api/v1/auth/me')).status).toBe(401);
    const res = await request(app).get('/api/v1/auth/me').set(auth('not-a-jwt'));
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_TOKEN');
  });

  it('returns the current user', async () => {
    const s = await login(app, ADMIN.email, ADMIN.password);
    const me = await request(app).get('/api/v1/auth/me').set(auth(s.accessToken));
    expect(me.status).toBe(200);
    expect(me.body.email).toBe(ADMIN.email);
  });
});

describe('refresh tokens', () => {
  it('requires the CSRF header', async () => {
    const s = await login(app, ADMIN.email, ADMIN.password);
    const res = await s.agent.post('/api/v1/auth/refresh');
    expect(res.status).toBe(403);
  });

  it('rotates the refresh token and keeps the session', async () => {
    const s = await login(app, ADMIN.email, ADMIN.password);
    const res = await s.agent.post('/api/v1/auth/refresh').set('X-CSRF-Token', s.csrf);
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeTruthy();
    const newRt = cookieValue(res.headers['set-cookie'] as unknown as string[], 'hle_rt');
    expect(newRt).toBeTruthy();
    expect(newRt).not.toBe(s.refreshToken);
    expect((await request(app).get('/api/v1/auth/me').set(auth(res.body.accessToken))).status).toBe(200);
  });

  it('treats an immediate replay as a concurrent refresh without ending the session', async () => {
    const s = await login(app, ADMIN.email, ADMIN.password);
    const first = await s.agent.post('/api/v1/auth/refresh').set('X-CSRF-Token', s.csrf);
    expect(first.status).toBe(200);
    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`hle_rt=${s.refreshToken}`, `hle_csrf=${s.csrf}`])
      .set('X-CSRF-Token', s.csrf);
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('REFRESH_RACE');
    expect((await request(app).get('/api/v1/auth/me').set(auth(first.body.accessToken))).status).toBe(200);
  });

  it('revokes the whole session when an old refresh token is reused after the grace window', async () => {
    const { db } = await import('../src/database/knex.js');
    const s = await login(app, ADMIN.email, ADMIN.password);
    const first = await s.agent.post('/api/v1/auth/refresh').set('X-CSRF-Token', s.csrf);
    expect(first.status).toBe(200);
    // Age the rotation past the grace window.
    await db('refresh_tokens').where({ revoked_reason: 'rotated' }).update({ revoked_at: new Date(Date.now() - 60_000).toISOString() });
    const reuse = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`hle_rt=${s.refreshToken}`, `hle_csrf=${s.csrf}`])
      .set('X-CSRF-Token', s.csrf);
    expect(reuse.status).toBe(401);
    expect(reuse.body.error.code).toBe('SESSION_REVOKED');
    const me = await request(app).get('/api/v1/auth/me').set(auth(first.body.accessToken));
    expect(me.status).toBe(401);
    expect(me.body.error.code).toBe('SESSION_REVOKED');
  });
});

describe('logout and sessions', () => {
  it('logout ends the session and its access token', async () => {
    const s = await login(app, ADMIN.email, ADMIN.password);
    const out = await s.agent.post('/api/v1/auth/logout').set('X-CSRF-Token', s.csrf);
    expect(out.status).toBe(204);
    expect((await request(app).get('/api/v1/auth/me').set(auth(s.accessToken))).status).toBe(401);
    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`hle_rt=${s.refreshToken}`, `hle_csrf=${s.csrf}`])
      .set('X-CSRF-Token', s.csrf);
    expect(replay.status).toBe(401);
  });

  it('lists sessions, marks the current one, and revokes another', async () => {
    const a = await login(app, ADMIN.email, ADMIN.password);
    const b = await login(app, ADMIN.email, ADMIN.password);
    const list = await request(app).get('/api/v1/auth/sessions').set(auth(a.accessToken));
    const current = list.body.data.find((x: { current: boolean }) => x.current);
    expect(current).toBeTruthy();
    const other = list.body.data.find((x: { current: boolean }) => !x.current);
    const bSession = (await request(app).get('/api/v1/auth/sessions').set(auth(b.accessToken))).body.data.find((x: { current: boolean }) => x.current);
    expect(other).toBeTruthy();
    expect((await request(app).delete(`/api/v1/auth/sessions/${bSession.id}`).set(auth(a.accessToken))).status).toBe(204);
    expect((await request(app).get('/api/v1/auth/me').set(auth(b.accessToken))).status).toBe(401);
    expect((await request(app).get('/api/v1/auth/me').set(auth(a.accessToken))).status).toBe(200);
  });

  it('logout-all ends every session', async () => {
    const a = await login(app, ADMIN.email, ADMIN.password);
    const b = await login(app, ADMIN.email, ADMIN.password);
    expect((await request(app).post('/api/v1/auth/logout-all').set(auth(a.accessToken))).status).toBe(200);
    expect((await request(app).get('/api/v1/auth/me').set(auth(a.accessToken))).status).toBe(401);
    expect((await request(app).get('/api/v1/auth/me').set(auth(b.accessToken))).status).toBe(401);
  });
});

describe('password changes', () => {
  it('forces a flagged user to change password before using the API', async () => {
    const admin = await login(app, ADMIN.email, ADMIN.password);
    const viewer = (await request(app).get('/api/v1/roles').set(auth(admin.accessToken))).body.data.find((r: { key: string }) => r.key === 'viewer');
    await request(app)
      .post('/api/v1/users')
      .set(auth(admin.accessToken))
      .send({ email: 'newhire@hotel.test', fullName: 'New Hire', password: 'Temporary-Pass-1', roleIds: [viewer.id] });

    const s = await login(app, 'newhire@hotel.test', 'Temporary-Pass-1');
    expect(s.body.user.mustChangePassword).toBe(true);
    expect((await request(app).get('/api/v1/audit-logs').set(auth(s.accessToken))).status).toBe(403);

    const weak = await request(app).post('/api/v1/auth/change-password').set(auth(s.accessToken)).send({ currentPassword: 'Temporary-Pass-1', newPassword: 'short' });
    expect(weak.status).toBe(422);
    const ok = await request(app).post('/api/v1/auth/change-password').set(auth(s.accessToken)).send({ currentPassword: 'Temporary-Pass-1', newPassword: 'Brand-New-Pass-2' });
    expect(ok.status).toBe(200);
    expect(ok.body.mustChangePassword).toBe(false);
    expect((await request(app).get('/api/v1/audit-logs').set(auth(s.accessToken))).status).toBe(200);
    expect((await request(app).post('/api/v1/auth/login').send({ email: 'newhire@hotel.test', password: 'Brand-New-Pass-2' })).status).toBe(200);
  });
});
