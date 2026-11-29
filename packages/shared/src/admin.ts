import type { JobQueueSummary } from './jobs.js';
import type { PermissionKey } from './permissions.js';

/**
 * Phase 16: platform administration. System settings that change behaviour at run time, API keys
 * for other systems (PMS, BI tools) and database backups.
 */

export interface SystemSettings {
  /** Shown on the sign-in page and in the web admin. */
  platformName: string;
  supportEmail: string;
  supportPhone: string;
  passwordMinLength: number;
  /** Every user must turn on two-step sign-in (authenticator app) before using the web admin. */
  requireTwoFactor: boolean;
  /** How long a sign-in lasts without being used. */
  sessionDays: number;
  maxFailedLogins: number;
  lockoutMinutes: number;
  /** 0 keeps the audit log for ever. */
  auditRetentionDays: number;
  deviceEventRetentionDays: number;
  usageRetentionDays: number;
  dailyBackup: boolean;
  /** Hour of the day (UTC) the daily backup runs. */
  backupHourUtc: number;
  backupsToKeep: number;
}

export type SettingKey = keyof SystemSettings;

/** Inclusive limits of the numeric settings. */
export const SETTING_LIMITS = {
  passwordMinLength: { min: 10, max: 64 },
  sessionDays: { min: 1, max: 90 },
  maxFailedLogins: { min: 3, max: 20 },
  lockoutMinutes: { min: 1, max: 1440 },
  auditRetentionDays: { min: 0, max: 3650 },
  deviceEventRetentionDays: { min: 30, max: 365 },
  usageRetentionDays: { min: 30, max: 730 },
  backupHourUtc: { min: 0, max: 23 },
  backupsToKeep: { min: 1, max: 60 },
} as const satisfies Partial<Record<SettingKey, { min: number; max: number }>>;

/** A non-zero audit retention shorter than this is refused: the log must cover an investigation. */
export const AUDIT_RETENTION_MIN_DAYS = 90;
export const PLATFORM_NAME_MAX = 60;

export const DEFAULT_SETTINGS: SystemSettings = {
  platformName: 'Hotel Launcher',
  supportEmail: '',
  supportPhone: '',
  passwordMinLength: 12,
  requireTwoFactor: false,
  sessionDays: 14,
  maxFailedLogins: 5,
  lockoutMinutes: 15,
  auditRetentionDays: 0,
  deviceEventRetentionDays: 90,
  usageRetentionDays: 400,
  dailyBackup: true,
  backupHourUtc: 2,
  backupsToKeep: 14,
};

export interface SettingsResponse {
  settings: SystemSettings;
  updatedAt: string | null;
  updatedBy: string | null;
}

/** What the sign-in page and every signed-in user may read. */
export interface PublicSettings {
  platformName: string;
  supportEmail: string;
  supportPhone: string;
  passwordMinLength: number;
}

/** Password rule text for forms, from the configured minimum length. */
export const passwordPolicyText = (minLength: number) => `At least ${minLength} characters, with an uppercase letter, a lowercase letter and a digit`;

// ---------------------------------------------------------------------------------------------
// API keys

/** Keys look like hle_<8 character id>_<secret>; the id part is shown in lists to tell keys apart. */
export const API_KEY_PREFIX = 'hle_';
export const API_KEY_HEADER = 'x-api-key';
export const API_KEY_NAME_MAX = 80;
export const API_KEY_EXPIRY_DAYS = [30, 90, 180, 365] as const;

/** Permissions an API key can never carry, whatever its creator holds. */
export const API_KEY_EXCLUDED_PERMISSIONS: readonly PermissionKey[] = [
  'apikeys.manage',
  'backups.manage',
  'system.maintenance',
  'settings.manage',
  'roles.create',
  'roles.update',
  'roles.delete',
  'users.create',
  'users.update',
  'users.delete',
  'remote.assist',
];

export type ApiKeyStatus = 'active' | 'expired' | 'revoked';

export interface ApiKey {
  id: string;
  name: string;
  /** The visible start of the key, e.g. hle_k3j9x2ab. */
  prefix: string;
  permissions: PermissionKey[];
  allHotels: boolean;
  hotels: { id: string; name: string }[];
  status: ApiKeyStatus;
  expiresAt: string | null;
  lastUsedAt: string | null;
  lastUsedIp: string | null;
  createdBy: string | null;
  createdAt: string;
  revokedAt: string | null;
}

export interface ApiKeyInput {
  name: string;
  permissions: PermissionKey[];
  allHotels: boolean;
  hotelIds: string[];
  /** null: the key does not expire. */
  expiresInDays: number | null;
}

/** The secret is returned once, when the key is created. */
export interface CreatedApiKey {
  apiKey: ApiKey;
  secret: string;
}

export function apiKeyStatus(k: { revokedAt: string | null; expiresAt: string | null }, now = new Date()): ApiKeyStatus {
  if (k.revokedAt) return 'revoked';
  if (k.expiresAt && Date.parse(k.expiresAt) <= now.getTime()) return 'expired';
  return 'active';
}

// ---------------------------------------------------------------------------------------------
// Backups

export const BACKUP_KINDS = ['manual', 'scheduled', 'pre_restore', 'uploaded'] as const;
export type BackupKind = (typeof BACKUP_KINDS)[number];
export const BACKUP_NOTE_MAX = 200;
/** Largest backup file that can be uploaded for a restore. */
export const BACKUP_UPLOAD_MAX_BYTES = 1024 * 1024 * 1024;

export interface Backup {
  id: string;
  fileName: string;
  kind: BackupKind;
  note: string;
  sizeBytes: number;
  tables: number;
  rows: number;
  databaseClient: 'sqlite' | 'postgres';
  /** The newest database migration when the backup was made; a restore needs the same. */
  schemaVersion: string;
  /** Whether this server can restore it: same database type and schema version. */
  restorable: boolean;
  createdBy: string | null;
  createdAt: string;
}

// ---------------------------------------------------------------------------------------------
// System status

export interface SystemInfo {
  version: string;
  nodeVersion: string;
  platform: string;
  startedAt: string;
  serverTime: string;
  database: { client: 'sqlite' | 'postgres'; schemaVersion: string; migrations: number; tables: number; rows: number };
  counts: { hotels: number; rooms: number; tvs: number; tvsOnline: number; users: number; activeUsers: number; activeSessions: number; activeApiKeys: number };
  storage: { label: string; path: string; bytes: number; files: number }[];
  backups: { count: number; lastAt: string | null; lastScheduledAt: string | null; dailyBackup: boolean; nextScheduledAt: string | null };
  jobs: JobQueueSummary;
  /** Live connections to this server instance. */
  realtime: { tvsConnected: number; adminClients: number };
}
