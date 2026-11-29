import { z } from 'zod';
import { LAUNCHER_PACKAGE_DEFAULT, PACKAGE_NAME_PATTERN } from '@hle/shared';

/** An empty value in .env means "not set". */
const optional = <T extends z.ZodType>(schema: T) => z.preprocess((v) => (v === '' ? undefined : v), schema.optional());

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

/** Fewer than 12 distinct characters, or a well-known placeholder word, is not a random secret. */
export function weakSecret(secret: string): boolean {
  return new Set(secret).size < 12 || /change.?me|secret|password|example|placeholder/i.test(secret);
}

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    CORS_ORIGINS: z.string().default('http://localhost:5173'),
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

    DB_CLIENT: z.enum(['sqlite', 'postgres']).default('sqlite'),
    SQLITE_FILENAME: z.string().default('./data/hle.sqlite'),
    DATABASE_URL: z.string().optional(),
    /** PostgreSQL schema to use (created if missing). Lets several environments share one database. */
    DB_SCHEMA: z.string().regex(/^[a-z_][a-z0-9_]{0,62}$/).optional(),
    DB_POOL_MIN: z.coerce.number().int().min(0).default(2),
    DB_POOL_MAX: z.coerce.number().int().positive().default(20),

    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    /** The secret before a rotation: tokens it signed stay valid until they expire (at most an hour). */
    JWT_ACCESS_SECRET_PREVIOUS: optional(z.string().min(32)),
    JWT_ISSUER: z.string().default('hotel-launcher-enterprise'),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),
    COOKIE_SECURE: bool,
    /** Refuse plain HTTP (behind a proxy, set TRUST_PROXY so the original scheme is known). Defaults to on in production. */
    FORCE_HTTPS: optional(z.enum(['true', 'false', '1', '0'])),
    /** 32 random bytes, base64 (openssl rand -base64 32). Encrypts stored secrets such as webhook URLs and Wi-Fi passwords. */
    DATA_ENCRYPTION_KEY: optional(z.string()),
    /** Comma-separated keys used before a rotation; values sealed with them are re-encrypted on start. */
    DATA_ENCRYPTION_PREVIOUS_KEYS: optional(z.string()),
    LOGIN_MAX_FAILED_ATTEMPTS: z.coerce.number().int().min(1).default(5),
    LOGIN_LOCKOUT_MINUTES: z.coerce.number().int().min(1).default(15),

    /** Directory for uploaded media (hotel logos, later branding and content). Served under /media. */
    MEDIA_DIR: z.string().default('./data/media'),
    /** Directory for uploaded APKs. Not public: TVs download them with their device credentials. */
    APP_STORAGE_DIR: z.string().default('./data/apps'),
    /** Directory for database backups (Administration > Backups). Not public; keep it on a disk that is itself backed up. */
    BACKUP_DIR: z.string().default('./data/backups'),
    /** Package name of the launcher; OTA only accepts builds of this package. */
    LAUNCHER_PACKAGE: z.string().regex(PACKAGE_NAME_PATTERN).default(LAUNCHER_PACKAGE_DEFAULT),
    /** Launcher APKs shipped inside the release image; listed under Launcher updates at start. */
    BUNDLED_LAUNCHER_DIR: z.string().default(''),

    /** SMTP server for email alerts, e.g. smtp://user:pass@mail.example.com:587 or smtps://…:465. Email channels need it. */
    SMTP_URL: z.string().regex(/^smtps?:\/\//, 'SMTP_URL must start with smtp:// or smtps://').optional(),
    SMTP_FROM: z.string().default('Hotel Launcher <alerts@localhost>'),
    /** Address of the web admin, used for links in alert notifications. */
    ADMIN_URL: z.url().optional(),

    /** Bearer token Prometheus sends to GET /api/v1/metrics (openssl rand -hex 32). Without it, metrics are off. */
    METRICS_TOKEN: optional(z.string().min(32, 'METRICS_TOKEN must be at least 32 characters (openssl rand -hex 32)')),

    /** Open-Meteo forecast and geocoding APIs for the welcome screen weather (free, no key). Point them at a self-hosted Open-Meteo if you run one. */
    WEATHER_API_URL: z.url().default('https://api.open-meteo.com'),
    GEOCODING_API_URL: z.url().default('https://geocoding-api.open-meteo.com'),

    BOOTSTRAP_ADMIN_EMAIL: z.string().optional(),
    BOOTSTRAP_ADMIN_PASSWORD: z.string().optional(),
    BOOTSTRAP_ADMIN_NAME: z.string().default('Platform Administrator'),
  })
  .superRefine((env, ctx) => {
    if (env.DB_CLIENT === 'postgres' && !env.DATABASE_URL) {
      ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'DATABASE_URL is required when DB_CLIENT=postgres' });
    }
    if (env.NODE_ENV === 'production' && !env.COOKIE_SECURE) {
      ctx.addIssue({ code: 'custom', path: ['COOKIE_SECURE'], message: 'COOKIE_SECURE must be true in production' });
    }
    if (env.NODE_ENV === 'production' && !env.DATA_ENCRYPTION_KEY) {
      ctx.addIssue({ code: 'custom', path: ['DATA_ENCRYPTION_KEY'], message: 'DATA_ENCRYPTION_KEY is required in production (openssl rand -base64 32)' });
    }
    if (env.NODE_ENV === 'production' && weakSecret(env.JWT_ACCESS_SECRET)) {
      ctx.addIssue({ code: 'custom', path: ['JWT_ACCESS_SECRET'], message: 'JWT_ACCESS_SECRET looks like a placeholder; generate one with openssl rand -base64 48' });
    }
    for (const [name, value] of [['DATA_ENCRYPTION_KEY', env.DATA_ENCRYPTION_KEY], ...(env.DATA_ENCRYPTION_PREVIOUS_KEYS ?? '').split(',').filter((k) => k.trim()).map((k) => ['DATA_ENCRYPTION_PREVIOUS_KEYS', k.trim()])] as const) {
      if (value !== undefined && Buffer.from(value, 'base64').length !== 32) {
        ctx.addIssue({ code: 'custom', path: [name], message: `${name} must be 32 bytes in base64 (openssl rand -base64 32)` });
      }
    }
  });

export type Env = z.infer<typeof schema>;

/** Checks a set of environment variables; throws with every problem listed. */
export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${lines}`);
  }
  return parsed.data;
}

export const env: Env = parseEnv(process.env);

export const corsOrigins = env.CORS_ORIGINS.split(',')
  .map((o) => o.trim())
  .filter(Boolean);

/** HTTPS is enforced unless FORCE_HTTPS is false; by default only in production. */
export const httpsEnforced = (): boolean => (env.FORCE_HTTPS === undefined ? env.NODE_ENV === 'production' : env.FORCE_HTTPS === 'true' || env.FORCE_HTTPS === '1');
