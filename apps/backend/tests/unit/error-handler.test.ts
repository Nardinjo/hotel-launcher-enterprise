import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { errorHandler, notFoundHandler } from '../../src/middleware/error-handler.js';
import { Errors } from '../../src/utils/errors.js';

function appThrowing(err: unknown) {
  const app = express();
  app.use(express.json({ limit: '10b' }));
  app.post('/json', (_req, res) => res.json({ ok: true }));
  app.get('/boom', () => {
    throw err;
  });
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

describe('API errors', () => {
  it('passes on the status, code, message and details of known errors', async () => {
    const res = await request(appThrowing(Errors.conflict('Room 101 already exists'))).get('/boom');
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'CONFLICT', message: 'Room 101 already exists' });
  });

  it('turns a database unique violation on either database into a 409', async () => {
    for (const code of ['SQLITE_CONSTRAINT_UNIQUE', 'SQLITE_CONSTRAINT_PRIMARYKEY', '23505']) {
      const res = await request(appThrowing(Object.assign(new Error('duplicate key value violates unique constraint "users_email_unique"'), { code }))).get('/boom');
      expect(res.status).toBe(409);
      expect(res.body.error.message).not.toContain('users_email_unique');
    }
  });

  it('answers malformed and oversized JSON with 400 and 413', async () => {
    const app = appThrowing(null);
    expect((await request(app).post('/json').set('content-type', 'application/json').send('{"a":')).body.error.code).toBe('BAD_REQUEST');
    expect((await request(app).post('/json').set('content-type', 'application/json').send('{"long":"aaaaaaaaaaaaaaa"}')).status).toBe(413);
  });

  it('hides the details of unexpected errors from the caller', async () => {
    const res = await request(appThrowing(new Error('connect ECONNREFUSED 10.0.0.5:5432 password=hunter2'))).get('/boom');
    expect(res.status).toBe(500);
    expect(res.body.error).toEqual({ code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' });
    expect(JSON.stringify(res.body)).not.toContain('hunter2');
  });

  it('names the method and path of routes that do not exist', async () => {
    const res = await request(appThrowing(null)).delete('/nowhere');
    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({ code: 'ROUTE_NOT_FOUND', message: 'No route for DELETE /nowhere' });
  });
});
