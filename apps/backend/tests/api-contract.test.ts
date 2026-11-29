import { readFileSync } from 'node:fs';
import request from 'supertest';
import type { Express } from 'express';
import { beforeAll, describe, expect, it } from 'vitest';
import { ADMIN, auth, login, setupApp } from './helpers.js';
import { listRoutes, type RouteInfo } from '../src/monitoring/routes.js';

let app: Express;
let routes: RouteInfo[];

/** `/hotels/:hotelId/rooms/:id?x=1` and `/hotels/:id/rooms/:roomId` are the same route. */
const shape = (path: string) => path.split('?')[0]!.replace(/:\w+/g, ':').replace(/(.)\/$/, '$1');
const key = (r: RouteInfo) => `${r.method} ${shape(r.path)}`;
const ID = '00000000-0000-4000-8000-000000000000';
const call = (r: RouteInfo, headers: Record<string, string> = {}) => {
  const url = `/api/v1${r.path.replace(/:\w+/g, ID)}`;
  const req = request(app)[r.method.toLowerCase() as 'get'](url).set(headers);
  return r.method === 'GET' || r.method === 'DELETE' ? req : req.set('content-type', 'application/json').send('{}');
};

/** Routes anyone may call: health checks, signing in, TV enrolment, and new TVs announcing themselves. */
const PUBLIC = ['GET /health', 'GET /health/ready', 'POST /auth/login', 'POST /auth/login/two-factor', 'POST /auth/refresh', 'POST /auth/logout', 'GET /settings/public', 'POST /devices/register', 'POST /device/pairing'];
/** Routes with their own token instead of a user or a TV: Prometheus scraping with METRICS_TOKEN. */
const OWN_TOKEN = ['GET /metrics'];
/** Routes for any signed-in user, about their own account, whatever their permissions. */
const SELF_SERVICE = /^(GET|POST|DELETE) \/auth\//;

beforeAll(async () => {
  app = await setupApp();
  routes = listRoutes(app);
});

describe('API contract', () => {
  it('finds the routes', () => {
    expect(routes.length).toBeGreaterThan(150);
  });

  it('documents every route in docs/api.md, and documents no route that does not exist', () => {
    const doc = readFileSync(new URL('../../../docs/api.md', import.meta.url), 'utf8');
    const documented = new Set<string>();
    for (const line of doc.split('\n')) {
      const cells = line.split('|').map((c) => c.trim());
      const methods = /^(GET|POST|PUT|PATCH|DELETE)([ ,/]+(GET|POST|PUT|PATCH|DELETE))*$/.test(cells[1] ?? '') ? cells[1]!.split(/[ ,/]+/) : [];
      for (const method of methods) for (const [, path] of (cells[2] ?? '').matchAll(/`([^`]+)`/g)) documented.add(`${method} ${shape(path!)}`);
    }
    const actual = new Set(routes.map(key));
    expect([...actual].filter((r) => !documented.has(r)), 'routes missing from docs/api.md').toEqual([]);
    expect([...documented].filter((r) => !actual.has(r)), 'documented routes that do not exist').toEqual([]);
  });

  it('answers 401 without credentials on every route except the public ones', async () => {
    const open: string[] = [];
    for (const r of routes) {
      const res = await call(r);
      if (res.status !== 401) open.push(key(r));
      else expect(res.body.error?.code, key(r)).toMatch(/^[A-Z_]+$/);
    }
    expect(open.sort()).toEqual([...PUBLIC].sort());
  });

  it('answers 401 to a forged token and to a device key on staff routes', async () => {
    const staff = routes.filter((r) => !PUBLIC.includes(key(r)) && !r.path.startsWith('/device/'));
    for (const r of staff) {
      expect((await call(r, { authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.forged' })).status, key(r)).toBe(401);
      expect((await call(r, { authorization: `Device ${ID}:not-a-secret` })).status, key(r)).toBe(401);
    }
  });

  it('checks a permission on every staff route: a signed-in user with no roles gets 403', async () => {
    const email = 'no-roles@hotel.test';
    const password = 'No-Roles-Password-2026!';
    const admin = await login(app, ADMIN.email, ADMIN.password);
    await request(app).post('/api/v1/users').set(auth(admin.accessToken)).send({ fullName: 'Nobody', email, password, roleIds: [], allHotels: true, hotelIds: [], mustChangePassword: false }).expect(201);
    const nobody = await login(app, email, password);
    const unguarded: string[] = [];
    for (const r of routes) {
      const k = key(r);
      if (PUBLIC.includes(k) || SELF_SERVICE.test(k) || r.path.startsWith('/device/')) continue;
      const res = await call(r, auth(nobody.accessToken));
      // A staff token is no use on a route with its own token, however many permissions it has.
      const expected = OWN_TOKEN.includes(k) ? 401 : 403;
      if (res.status !== expected) unguarded.push(`${k} → ${res.status}`);
    }
    expect(unguarded).toEqual([]);
    for (const k of OWN_TOKEN) {
      const [method, path] = k.split(' ') as [string, string];
      expect((await call({ method, path }, auth(admin.accessToken))).status, k).toBe(401);
    }
  });

  it('answers unknown routes in JSON, never an HTML page, and only says they do not exist to signed-in users', async () => {
    const anonymous = await request(app).get('/api/v1/no-such-thing');
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers['content-type']).toMatch(/application\/json/);
    const admin = await login(app, ADMIN.email, ADMIN.password);
    const res = await request(app).get('/api/v1/no-such-thing').set(auth(admin.accessToken));
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
  });
});
