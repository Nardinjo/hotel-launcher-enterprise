import request from 'supertest';
import type { Express } from 'express';
import type { LoginResponse } from '@hle/shared';
import { createApp } from '../src/app.js';
import { createSuperAdmin, prepareDatabase } from '../src/database/bootstrap.js';

export const ADMIN = { email: 'admin@hotel.test', password: 'Admin-Password-123', fullName: 'Admin User' };

let app: Express | null = null;

export async function setupApp(): Promise<Express> {
  if (app) return app;
  await prepareDatabase();
  await createSuperAdmin(ADMIN);
  app = createApp();
  return app;
}

export function cookieValue(setCookie: string[] | string | undefined, name: string): string | undefined {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const c of list) {
    const [pair] = c.split(';');
    const [k, ...v] = pair!.split('=');
    if (k === name) return v.join('=');
  }
  return undefined;
}

export interface LoggedIn {
  agent: ReturnType<typeof request.agent>;
  accessToken: string;
  csrf: string;
  refreshToken: string;
  body: LoginResponse;
}

export async function login(appInstance: Express, email: string, password: string): Promise<LoggedIn> {
  const agent = request.agent(appInstance);
  const res = await agent.post('/api/v1/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`Login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  const setCookie = res.headers['set-cookie'] as unknown as string[];
  return {
    agent,
    accessToken: res.body.accessToken,
    csrf: cookieValue(setCookie, 'hle_csrf')!,
    refreshToken: cookieValue(setCookie, 'hle_rt')!,
    body: res.body,
  };
}

export const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
