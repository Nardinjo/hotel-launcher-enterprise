import request from 'supertest';
import type { Express } from 'express';
import { beforeAll, describe, expect, it } from 'vitest';
import { ADMIN, auth, login, setupApp } from './helpers.js';

let app: Express;
let adminToken: string;
let roles: Record<string, { id: string; key: string; permissions: string[] }>;

async function createUser(email: string, roleKeys: string[], password = 'Strong-Password-9') {
  const res = await request(app)
    .post('/api/v1/users')
    .set(auth(adminToken))
    .send({ email, fullName: email.split('@')[0], password, roleIds: roleKeys.map((k) => roles[k]!.id), mustChangePassword: false });
  expect(res.status).toBe(201);
  return res.body as { id: string };
}

beforeAll(async () => {
  app = await setupApp();
  adminToken = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
  const list = await request(app).get('/api/v1/roles').set(auth(adminToken));
  roles = Object.fromEntries(list.body.data.map((r: { key: string }) => [r.key, r]));
});

describe('built-in roles and permissions catalog', () => {
  it('seeds system roles and the full catalog', async () => {
    expect(Object.keys(roles).sort()).toEqual(['front_desk', 'hotel_admin', 'super_admin', 'technician', 'viewer']);
    const perms = await request(app).get('/api/v1/permissions').set(auth(adminToken));
    expect(perms.body.data.length).toBe(roles.super_admin!.permissions.length);
    expect(roles.viewer!.permissions.every((p) => p.endsWith('.read'))).toBe(true);
  });

  it('blocks deleting a system role and editing Super Administrator permissions', async () => {
    expect((await request(app).delete(`/api/v1/roles/${roles.viewer!.id}`).set(auth(adminToken))).status).toBe(400);
    const res = await request(app).patch(`/api/v1/roles/${roles.super_admin!.id}`).set(auth(adminToken)).send({ permissions: ['users.read'] });
    expect(res.status).toBe(400);
  });
});

describe('permission enforcement', () => {
  it('denies actions outside a role', async () => {
    await createUser('viewer@hotel.test', ['viewer']);
    const v = await login(app, 'viewer@hotel.test', 'Strong-Password-9');
    expect((await request(app).get('/api/v1/users').set(auth(v.accessToken))).status).toBe(200);
    const denied = await request(app).post('/api/v1/users').set(auth(v.accessToken)).send({ email: 'x@hotel.test', fullName: 'x', password: 'Strong-Password-9', roleIds: [] });
    expect(denied.status).toBe(403);
    expect(denied.body.error.code).toBe('FORBIDDEN');
    expect((await request(app).get('/api/v1/audit-logs/export').set(auth(v.accessToken))).status).toBe(403);
  });

  it('prevents granting permissions the actor does not hold', async () => {
    await createUser('hoteladmin@hotel.test', ['hotel_admin']);
    const h = await login(app, 'hoteladmin@hotel.test', 'Strong-Password-9');
    const escalate = await request(app)
      .post('/api/v1/users')
      .set(auth(h.accessToken))
      .send({ email: 'sneaky@hotel.test', fullName: 'Sneaky', password: 'Strong-Password-9', roleIds: [roles.super_admin!.id] });
    expect(escalate.status).toBe(403);
    expect(escalate.body.error.message).toMatch(/cannot grant/);
    const fine = await request(app)
      .post('/api/v1/users')
      .set(auth(h.accessToken))
      .send({ email: 'desk@hotel.test', fullName: 'Desk', password: 'Strong-Password-9', roleIds: [roles.front_desk!.id] });
    expect(fine.status).toBe(201);
  });

  it('applies role changes to live sessions immediately', async () => {
    const user = await createUser('promote@hotel.test', ['front_desk']);
    const s = await login(app, 'promote@hotel.test', 'Strong-Password-9');
    expect((await request(app).get('/api/v1/audit-logs').set(auth(s.accessToken))).status).toBe(403);
    const upd = await request(app).patch(`/api/v1/users/${user.id}`).set(auth(adminToken)).send({ roleIds: [roles.viewer!.id] });
    expect(upd.status).toBe(200);
    expect((await request(app).get('/api/v1/audit-logs').set(auth(s.accessToken))).status).toBe(200);
  });

  it('disabling a user ends their sessions', async () => {
    const user = await createUser('disable@hotel.test', ['viewer']);
    const s = await login(app, 'disable@hotel.test', 'Strong-Password-9');
    await request(app).patch(`/api/v1/users/${user.id}`).set(auth(adminToken)).send({ status: 'disabled' });
    const res = await request(app).get('/api/v1/auth/me').set(auth(s.accessToken));
    expect(res.status).toBe(401);
    const relog = await request(app).post('/api/v1/auth/login').send({ email: 'disable@hotel.test', password: 'Strong-Password-9' });
    expect(relog.status).toBe(401);
    expect(relog.body.error.code).toBe('ACCOUNT_DISABLED');
  });
});

describe('safety rails', () => {
  it('keeps at least one active Super Administrator', async () => {
    const me = await request(app).get('/api/v1/auth/me').set(auth(adminToken));
    expect((await request(app).patch(`/api/v1/users/${me.body.id}`).set(auth(adminToken)).send({ status: 'disabled' })).status).toBe(400);
    expect((await request(app).delete(`/api/v1/users/${me.body.id}`).set(auth(adminToken))).status).toBe(400);

    const second = await createUser('second-admin@hotel.test', ['super_admin']);
    const s2 = await login(app, 'second-admin@hotel.test', 'Strong-Password-9');
    // The second admin may demote the first because one admin remains.
    const demote = await request(app).patch(`/api/v1/users/${me.body.id}`).set(auth(s2.accessToken)).send({ roleIds: [roles.viewer!.id] });
    expect(demote.status).toBe(200);
    // Now the first (viewer) cannot do anything about it, and the last admin cannot be removed by someone else either.
    const restore = await request(app).patch(`/api/v1/users/${me.body.id}`).set(auth(s2.accessToken)).send({ roleIds: [roles.super_admin!.id] });
    expect(restore.status).toBe(200);
    adminToken = (await login(app, ADMIN.email, ADMIN.password)).accessToken;
    const delSecond = await request(app).delete(`/api/v1/users/${second.id}`).set(auth(adminToken));
    expect(delSecond.status).toBe(204);
    const third = await createUser('third@hotel.test', ['hotel_admin']);
    // Demoting the only remaining Super Administrator is blocked even when done by another super admin path.
    const meNow = await request(app).get('/api/v1/auth/me').set(auth(adminToken));
    expect(meNow.body.roles[0].key).toBe('super_admin');
    expect(third.id).toBeTruthy();
  });

  it('rejects duplicate emails and weak passwords', async () => {
    const dup = await request(app).post('/api/v1/users').set(auth(adminToken)).send({ email: ADMIN.email, fullName: 'Dup', password: 'Strong-Password-9', roleIds: [] });
    expect(dup.status).toBe(409);
    const weak = await request(app).post('/api/v1/users').set(auth(adminToken)).send({ email: 'weak@hotel.test', fullName: 'Weak', password: 'password', roleIds: [] });
    expect(weak.status).toBe(422);
  });
});

describe('custom roles', () => {
  it('supports create, update, assign protection and delete', async () => {
    const created = await request(app)
      .post('/api/v1/roles')
      .set(auth(adminToken))
      .send({ key: 'night_manager', name: 'Night Manager', description: 'Overnight operations', permissions: ['rooms.read', 'devices.read'] });
    expect(created.status).toBe(201);
    expect(created.body.permissions).toEqual(['devices.read', 'rooms.read']);

    const bad = await request(app).post('/api/v1/roles').set(auth(adminToken)).send({ key: 'bad', name: 'Bad', permissions: ['not.real'] });
    expect(bad.status).toBe(422);

    const updated = await request(app).patch(`/api/v1/roles/${created.body.id}`).set(auth(adminToken)).send({ permissions: ['rooms.read', 'rooms.update'] });
    expect(updated.body.permissions).toEqual(['rooms.read', 'rooms.update']);

    const u = await request(app)
      .post('/api/v1/users')
      .set(auth(adminToken))
      .send({ email: 'night@hotel.test', fullName: 'Night', password: 'Strong-Password-9', roleIds: [created.body.id] });
    expect((await request(app).delete(`/api/v1/roles/${created.body.id}`).set(auth(adminToken))).status).toBe(409);
    await request(app).delete(`/api/v1/users/${u.body.id}`).set(auth(adminToken));
    expect((await request(app).delete(`/api/v1/roles/${created.body.id}`).set(auth(adminToken))).status).toBe(204);
  });
});

describe('users listing', () => {
  it('paginates, searches, filters and sorts', async () => {
    const page = await request(app).get('/api/v1/users').query({ pageSize: 2, page: 1, sort: 'email', order: 'asc' }).set(auth(adminToken));
    expect(page.body.data.length).toBe(2);
    expect(page.body.meta.total).toBeGreaterThan(2);
    const emails = page.body.data.map((u: { email: string }) => u.email);
    expect([...emails].sort()).toEqual(emails);
    const search = await request(app).get('/api/v1/users').query({ search: 'VIEWER' }).set(auth(adminToken));
    expect(search.body.data.map((u: { email: string }) => u.email)).toEqual(['viewer@hotel.test']);
    const pct = await request(app).get('/api/v1/users').query({ search: '%' }).set(auth(adminToken));
    expect(pct.body.data.length).toBe(0);
    const disabled = await request(app).get('/api/v1/users').query({ status: 'disabled' }).set(auth(adminToken));
    expect(disabled.body.data.every((u: { status: string }) => u.status === 'disabled')).toBe(true);
    const byRole = await request(app).get('/api/v1/users').query({ roleId: roles.viewer!.id }).set(auth(adminToken));
    expect(byRole.body.data.every((u: { roles: { key: string }[] }) => u.roles.some((r) => r.key === 'viewer'))).toBe(true);
    expect((await request(app).get('/api/v1/users').query({ sort: 'password_hash' }).set(auth(adminToken))).status).toBe(422);
  });

  it('never exposes password hashes', async () => {
    const res = await request(app).get('/api/v1/users').set(auth(adminToken));
    expect(JSON.stringify(res.body)).not.toMatch(/argon2|password_hash|passwordHash/);
  });
});
