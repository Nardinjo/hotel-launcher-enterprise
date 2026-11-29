import { z } from 'zod';
import { LAUNCHER_PACKAGE_DEFAULT, PACKAGE_NAME_PATTERN } from '@hle/shared';

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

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
    JWT_ISSUER: z.string().default('hotel-launcher-enterprise'),
    ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),
    COOKIE_SECURE: bool,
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

    /** SMTP server for email alerts, e.g. smtp://user:pass@mail.example.com:587 or smtps://…:465. Email channels need it. */
    SMTP_URL: z.string().regex(/^smtps?:\/\//, 'SMTP_URL must start with smtp:// or smtps://').optional(),
    SMTP_FROM: z.string().default('Hotel Launcher <alerts@localhost>'),
    /** Address of the web admin, used for links in alert notifications. */
    ADMIN_URL: z.url().optional(),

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
  });

export type Env = z.infer<typeof schema>;

function load(): Env {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${lines}`);
  }
  return parsed.data;
}

export const env: Env = load();

export const corsOrigins = env.CORS_ORIGINS.split(',')
  .map((o) => o.trim())
  .filter(Boolean);
