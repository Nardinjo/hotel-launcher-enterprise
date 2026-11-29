import request from 'supertest';
import type { Express } from 'express';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Hotel, Role, User } from '@hle/shared';
import { ADMIN, auth, login, setupApp, type LoggedIn } from './helpers.js';

let app: Express;
let admin: LoggedIn;
let roles: Record<string, Role>;
let rome: Hotel;
let paris: Hotel;

const api = () => request(app);
const PASSWORD = 'Staff-Password-2026!';
let n = 0;

async function newUser(role: string, extra: Record<string, unknown> = {}) {
  const email = `staff${++n}@hotel.test`;
  const user = (await api().post('/api/v1/users').set(auth(admin.accessToken)).send({ fullName: `Staff ${n}`, email, password: PASSWORD, roleIds: [roles[role]!.id], allHotels: true, hotelIds: [], mustChangePassword: false, ...extra }).expect(201)).body as User;
  return { user, email };
}
const signInStatus = async (email: string, password = PASSWORD) => (await api().post('/api/v1/auth/login').send({ email, password })).status;

beforeAll(async () => {
  app = await setupApp();
  admin = await login(app, ADMIN.email, ADMIN.password);
  const list = (await api().get('/api/v1/roles').set(auth(admin.accessToken)).expect(200)).body as Role[] | { data: Role[] };
  roles = Object.fromEntries((Array.isArray(list) ? list : list.data).map((r) => [r.name, r]));
  rome = (await api().post('/api/v1/hotels').set(auth(admin.accessToken)).send({ code: 'U-ROME', name: 'Rome', timezone: 'Europe/Rome' }).expect(201)).body;
  paris = (await api().post('/api/v1/hotels').set(auth(admin.accessToken)).send({ code: 'U-PARIS', name: 'Paris', timezone: 'Europe/Paris' }).expect(201)).body;
});

describe('editing users', () => {
  it('changes name, email, roles and hotels, and records what changed', async () => {
    const { user } = await newUser('Front Desk');
    const res = await api()
      .patch(`/api/v1/users/${user.id}`)
      .set(auth(admin.accessToken))
      .send({ fullName: '  Rosa Desk ', email: 'ROSA@hotel.test', roleIds: [roles['Technician']!.id], allHotels: false, hotelIds: [rome.id] })
      .expect(200);
    expect(res.body).toMatchObject({ fullName: 'Rosa Desk', email: 'rosa@hotel.test', allHotels: false });
    expect((res.body as User).roles.map((r) => r.name)).toEqual(['Technician']);
    expect((res.body as User).hotelIds).toEqual([rome.id]);
    const audit = (await api().get('/api/v1/audit-logs').query({ action: 'user.update', entityId: user.id }).set(auth(admin.accessToken)).expect(200)).body.data;
    expect(Object.keys(audit[0].metadata.changes).sort()).toEqual(['email', 'fullName', 'hotels', 'roles']);
    // The same values again change nothing and record nothing.
    await api().patch(`/api/v1/users/${user.id}`).set(auth(admin.accessToken)).send({ fullName: 'Rosa Desk', hotelIds: [rome.id] }).expect(200);
    expect((await api().get('/api/v1/audit-logs').query({ action: 'user.update', entityId: user.id }).set(auth(admin.accessToken)).expect(200)).body.data).toHaveLength(1);
  });

  it('refuses a taken email, unknown hotels and unknown roles', async () => {
    const { user } = await newUser('Front Desk');
    const { email: taken } = await newUser('Front Desk');
    expect((await api().patch(`/api/v1/users/${user.id}`).set(auth(admin.accessToken)).send({ email: taken })).status).toBe(409);
    expect((await api().patch(`/api/v1/users/${user.id}`).set(auth(admin.accessToken)).send({ allHotels: false, hotelIds: ['00000000-0000-4000-8000-000000000000'] })).status).toBe(422);
    expect((await api().patch(`/api/v1/users/${user.id}`).set(auth(admin.accessToken)).send({ roleIds: ['00000000-0000-4000-8000-000000000000'] })).status).toBe(422);
  });

  it('stops a disabled user at once: their sessions end and they cannot sign in', async () => {
    const { user, email } = await newUser('Technician');
    const session = await login(app, email, PASSWORD);
    await api().get('/api/v1/auth/me').set(auth(session.accessToken)).expect(200);
    await api().patch(`/api/v1/users/${user.id}`).set(auth(admin.accessToken)).send({ status: 'disabled' }).expect(200);
    expect((await session.agent.post('/api/v1/auth/refresh').set('X-CSRF-Token', session.csrf)).status).toBe(401);
    expect(await signInStatus(email)).toBe(401);
    await api().patch(`/api/v1/users/${user.id}`).set(auth(admin.accessToken)).send({ status: 'active' }).expect(200);
    expect(await signInStatus(email)).toBe(200);
  });

  it('does not let anyone disable, demote, re-scope or delete themselves', async () => {
    const me = admin.body.user.id;
    expect((await api().patch(`/api/v1/users/${me}`).set(auth(admin.accessToken)).send({ status: 'disabled' })).status).toBe(400);
    expect((await api().patch(`/api/v1/users/${me}`).set(auth(admin.accessToken)).send({ roleIds: [roles['Read Only']!.id] })).status).toBe(400);
    expect((await api().patch(`/api/v1/users/${me}`).set(auth(admin.accessToken)).send({ allHotels: false, hotelIds: [rome.id] })).status).toBe(400);
    expect((await api().delete(`/api/v1/users/${me}`).set(auth(admin.accessToken))).status).toBe(400);
  });

  it('keeps staff limited to some hotels from managing anyone with wider access', async () => {
    const { email } = await newUser('Hotel Administrator', { allHotels: false, hotelIds: [rome.id] });
    const manager = await login(app, email, PASSWORD);
    const { user: everywhere } = await newUser('Front Desk');
    const { user: inParis } = await newUser('Front Desk', { allHotels: false, hotelIds: [paris.id] });
    const { user: inRome } = await newUser('Front Desk', { allHotels: false, hotelIds: [rome.id] });
    for (const target of [everywhere, inParis]) {
      expect((await api().patch(`/api/v1/users/${target.id}`).set(auth(manager.accessToken)).send({ fullName: 'Nope' })).status).toBe(403);
      expect((await api().post(`/api/v1/users/${target.id}/reset-password`).set(auth(manager.accessToken)).send({ password: 'Brand-New-Pass-2026!' })).status).toBe(403);
    }
    await api().patch(`/api/v1/users/${inRome.id}`).set(auth(manager.accessToken)).send({ fullName: 'Romana' }).expect(200);
    // Nor give access beyond their own.
    expect((await api().patch(`/api/v1/users/${inRome.id}`).set(auth(manager.accessToken)).send({ hotelIds: [rome.id, paris.id] })).status).toBe(403);
  });
});

describe('account recovery by an administrator', () => {
  it('resets a password: the old one stops working and the user must choose a new one', async () => {
    const { user, email } = await newUser('Technician');
    const session = await login(app, email, PASSWORD);
    expect((await api().post(`/api/v1/users/${user.id}/reset-password`).set(auth(admin.accessToken)).send({ password: 'short' })).status).toBe(422);
    await api().post(`/api/v1/users/${user.id}/reset-password`).set(auth(admin.accessToken)).send({ password: 'Temporary-Pass-2026!', mustChangePassword: true }).expect(204);
    expect(await signInStatus(email)).toBe(401);
    expect((await session.agent.post('/api/v1/auth/refresh').set('X-CSRF-Token', session.csrf)).status).toBe(401);
    const fresh = await login(app, email, 'Temporary-Pass-2026!');
    expect(fresh.body.user.mustChangePassword).toBe(true);
  });

  it('unlocks an account locked by wrong passwords', async () => {
    const { user, email } = await newUser('Technician');
    for (let i = 0; i < 3; i++) await api().post('/api/v1/auth/login').send({ email, password: 'wrong-password' });
    expect(await signInStatus(email)).not.toBe(200);
    await api().post(`/api/v1/users/${user.id}/unlock`).set(auth(admin.accessToken)).expect(200);
    expect(await signInStatus(email)).toBe(200);
  });

  it('signs a user out everywhere', async () => {
    const { user, email } = await newUser('Technician');
    const a = await login(app, email, PASSWORD);
    const b = await login(app, email, PASSWORD);
    const res = await api().post(`/api/v1/users/${user.id}/revoke-sessions`).set(auth(admin.accessToken)).expect(200);
    expect(res.body.revoked).toBeGreaterThanOrEqual(2);
    for (const s of [a, b]) expect((await s.agent.post('/api/v1/auth/refresh').set('X-CSRF-Token', s.csrf)).status).toBe(401);
  });

  it('refuses to reset two-step sign-in for someone who does not use it, or for yourself', async () => {
    const { user } = await newUser('Technician');
    expect((await api().post(`/api/v1/users/${user.id}/two-factor/reset`).set(auth(admin.accessToken))).status).toBe(409);
    expect((await api().post(`/api/v1/users/${admin.body.user.id}/two-factor/reset`).set(auth(admin.accessToken))).status).toBe(403);
  });

  it('deletes a user, who can no longer sign in, and cannot be found', async () => {
    const { user, email } = await newUser('Read Only');
    await api().delete(`/api/v1/users/${user.id}`).set(auth(admin.accessToken)).expect(204);
    expect(await signInStatus(email)).toBe(401);
    expect((await api().get(`/api/v1/users/${user.id}`).set(auth(admin.accessToken))).status).toBe(404);
    expect((await api().delete(`/api/v1/users/${user.id}`).set(auth(admin.accessToken))).status).toBe(404);
  });
});
