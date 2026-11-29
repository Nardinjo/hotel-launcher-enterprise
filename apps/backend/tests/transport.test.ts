import jwt from 'jsonwebtoken';
import request from 'supertest';
import type { Express } from 'express';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { ADMIN, setupApp } from './helpers.js';

let app: Express;
const https = { 'X-Forwarded-Proto': 'https' };

beforeAll(async () => {
  await setupApp();
  // A production-like server behind one proxy, with a token key that was just rotated.
  env.FORCE_HTTPS = 'true';
  env.TRUST_PROXY = 1;
  env.JWT_ACCESS_SECRET_PREVIOUS = 'previous-secret-that-was-rotated-out-of-service';
  app = createApp();
});

describe('HTTPS', () => {
  it('refuses API calls over plain HTTP and redirects page loads', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: ADMIN.email, password: ADMIN.password }).expect(403);
    expect(res.body.error.code).toBe('HTTPS_REQUIRED');
    const page = await request(app).get('/media/logo.png').expect(308);
    expect(page.headers.location).toMatch(/^https:\/\/[^/]+\/media\/logo\.png$/);
    await request(app).get('/api/v1/health').expect(200);
  });

  it('works through the proxy over HTTPS and tells browsers to stay on HTTPS', async () => {
    const res = await request(app).post('/api/v1/auth/login').set(https).send({ email: ADMIN.email, password: ADMIN.password }).expect(200);
    expect(res.headers['strict-transport-security']).toBe('max-age=31536000; includeSubDomains');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
  });

  it('lets a Prometheus next to the API scrape metrics over plain HTTP, but not through the proxy', async () => {
    env.METRICS_TOKEN = 'metrics-token-0123456789abcdef0123456789abcdef';
    try {
      const scrape = () => request(app).get('/api/v1/metrics').set('Authorization', `Bearer ${env.METRICS_TOKEN}`);
      await scrape().expect(200);
      expect((await scrape().set('X-Forwarded-For', '203.0.113.9').expect(403)).body.error.code).toBe('HTTPS_REQUIRED');
      expect((await scrape().set('X-Forwarded-Proto', 'http').expect(403)).body.error.code).toBe('HTTPS_REQUIRED');
      await scrape().set(https).set('X-Forwarded-For', '203.0.113.9').expect(200);
    } finally {
      env.METRICS_TOKEN = undefined;
    }
  });
});

describe('request bodies', () => {
  it('only accepts JSON (or file uploads) for changes', async () => {
    const form = await request(app).post('/api/v1/auth/login').set(https).type('form').send({ email: ADMIN.email, password: ADMIN.password }).expect(415);
    expect(form.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    await request(app).post('/api/v1/auth/login').set(https).set('Content-Type', 'text/plain').send(JSON.stringify({ email: ADMIN.email, password: ADMIN.password })).expect(415);
  });
});

describe('token signing key rotation', () => {
  it('accepts tokens signed with the previous key, and nothing else', async () => {
    const login = await request(app).post('/api/v1/auth/login').set(https).send({ email: ADMIN.email, password: ADMIN.password }).expect(200);
    const claims = jwt.decode(login.body.accessToken) as jwt.JwtPayload;
    const sign = (secret: string) =>
      jwt.sign({ sid: claims.sid, typ: 'access' }, secret, { algorithm: 'HS256', subject: claims.sub!, issuer: claims.iss!, audience: 'hle-admin', expiresIn: 60 });
    await request(app).get('/api/v1/auth/me').set(https).set('Authorization', `Bearer ${sign('previous-secret-that-was-rotated-out-of-service')}`).expect(200);
    await request(app).get('/api/v1/auth/me').set(https).set('Authorization', `Bearer ${sign('some-other-secret-nobody-configured-here')}`).expect(401);
    const none = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${login.body.accessToken.split('.')[1]}.`;
    await request(app).get('/api/v1/auth/me').set(https).set('Authorization', `Bearer ${none}`).expect(401);
  });
});
