import { describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import { parseEnv } from '../../src/config/env.js';

const key = () => randomBytes(32).toString('base64');
const base = { JWT_ACCESS_SECRET: randomBytes(48).toString('base64') };
const production = { ...base, NODE_ENV: 'production', COOKIE_SECURE: 'true', DATA_ENCRYPTION_KEY: key() };

const problems = (source: Record<string, string>) => {
  try {
    parseEnv(source);
    return [];
  } catch (err) {
    return (err as Error).message.split('\n').slice(1).map((l) => l.trim().split(':')[0]);
  }
};

describe('environment configuration', () => {
  it('starts in development with only a token secret, with SQLite and sensible defaults', () => {
    const env = parseEnv(base);
    expect(env).toMatchObject({ NODE_ENV: 'development', PORT: 4000, DB_CLIENT: 'sqlite', ACCESS_TOKEN_TTL_SECONDS: 900, LOGIN_MAX_FAILED_ATTEMPTS: 5 });
  });

  it('refuses a short token secret, and PostgreSQL without an address', () => {
    expect(problems({ JWT_ACCESS_SECRET: 'short' })).toEqual(['JWT_ACCESS_SECRET']);
    expect(problems({ ...base, DB_CLIENT: 'postgres' })).toEqual(['DATABASE_URL']);
    expect(problems({ ...base, DB_SCHEMA: 'Bad-Schema' })).toEqual(['DB_SCHEMA']);
  });

  it('insists on secure cookies, an encryption key and a real token secret in production', () => {
    expect(problems(production)).toEqual([]);
    expect(problems({ ...production, COOKIE_SECURE: 'false' })).toEqual(['COOKIE_SECURE']);
    expect(problems({ ...production, DATA_ENCRYPTION_KEY: '' })).toEqual(['DATA_ENCRYPTION_KEY']);
    expect(problems({ ...production, JWT_ACCESS_SECRET: 'change-me-change-me-change-me-change-me' })).toEqual(['JWT_ACCESS_SECRET']);
  });

  it('checks every encryption key is 32 bytes, including the previous ones kept for rotation', () => {
    expect(problems({ ...base, DATA_ENCRYPTION_KEY: Buffer.alloc(16).toString('base64') })).toEqual(['DATA_ENCRYPTION_KEY']);
    expect(problems({ ...base, DATA_ENCRYPTION_KEY: key(), DATA_ENCRYPTION_PREVIOUS_KEYS: `${key()}, ${Buffer.alloc(8).toString('base64')}` })).toEqual(['DATA_ENCRYPTION_PREVIOUS_KEYS']);
    expect(problems({ ...base, DATA_ENCRYPTION_KEY: key(), DATA_ENCRYPTION_PREVIOUS_KEYS: `${key()},${key()}` })).toEqual([]);
  });

  it('lists every problem at once', () => {
    expect(problems({ JWT_ACCESS_SECRET: 'x', PORT: 'abc', LOG_LEVEL: 'loud' }).sort()).toEqual(['JWT_ACCESS_SECRET', 'LOG_LEVEL', 'PORT']);
  });
});
