import { DEFAULT_SETTINGS, SETTING_LIMITS, type PublicSettings, type SettingKey, type SettingsResponse, type SystemSettings } from '@hle/shared';
import { env } from '../config/env.js';
import { db } from '../database/knex.js';
import { SettingsRepository } from '../repositories/settings.repository.js';
import { nowIso, parseJson, toIso } from '../utils/time.js';
import { auditService } from './audit.service.js';
import type { Actor } from './user.service.js';
import { Errors } from '../utils/errors.js';

const clamp = (key: keyof typeof SETTING_LIMITS, v: number) => Math.min(SETTING_LIMITS[key].max, Math.max(SETTING_LIMITS[key].min, v));

/**
 * System settings: defaults from the code (and, for sign-in rules, from the environment the server
 * was started with), overridden by what administrators saved. Read on every sign-in and by the
 * hourly jobs, so they are cached for a few seconds and dropped on every change.
 */
export class SettingsService {
  static readonly CACHE_MS = 10_000;
  private cache: { value: SystemSettings; until: number } | null = null;

  constructor(private readonly repo = new SettingsRepository()) {}

  defaults(): SystemSettings {
    return {
      ...DEFAULT_SETTINGS,
      sessionDays: clamp('sessionDays', env.REFRESH_TOKEN_TTL_DAYS),
      maxFailedLogins: clamp('maxFailedLogins', env.LOGIN_MAX_FAILED_ATTEMPTS),
      lockoutMinutes: clamp('lockoutMinutes', env.LOGIN_LOCKOUT_MINUTES),
    };
  }

  async current(): Promise<SystemSettings> {
    if (this.cache && this.cache.until > Date.now()) return this.cache.value;
    const value = this.defaults();
    const writable = value as unknown as Record<string, unknown>;
    for (const row of await this.repo.all()) {
      const parsed = parseJson<unknown>(row.value);
      if (row.key in value && typeof parsed === typeof writable[row.key]) writable[row.key] = parsed;
    }
    this.cache = { value, until: Date.now() + SettingsService.CACHE_MS };
    return value;
  }

  async get(): Promise<SettingsResponse> {
    const [settings, last] = await Promise.all([this.current(), this.repo.lastChange()]);
    return { settings, updatedAt: toIso(last?.updated_at), updatedBy: last?.email ?? null };
  }

  async publicSettings(): Promise<PublicSettings> {
    const s = await this.current();
    return { platformName: s.platformName, supportEmail: s.supportEmail, supportPhone: s.supportPhone, passwordMinLength: s.passwordMinLength };
  }

  /** Saves the settings that changed and records each change in the audit log. */
  async update(actor: Actor, patch: Partial<SystemSettings>): Promise<SettingsResponse> {
    const before = await this.current();
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    for (const [key, to] of Object.entries(patch) as [SettingKey, unknown][]) {
      if (to !== undefined && before[key] !== to) changes[key] = { from: before[key], to };
    }
    if (changes.requireTwoFactor?.to === true) {
      // Otherwise the person turning it on would be the first one held back by it.
      const me = (await db('users').where('id', actor.ctx.actorId).first('totp_enabled_at')) as { totp_enabled_at: unknown } | undefined;
      if (!me?.totp_enabled_at) throw Errors.validation([{ path: 'requireTwoFactor', message: 'Turn on two-step sign-in for your own account first (My account)' }]);
    }
    if (Object.keys(changes).length) {
      const at = nowIso();
      await db.transaction(async (trx) => {
        const repo = new SettingsRepository(trx);
        for (const [key, { to }] of Object.entries(changes)) await repo.put({ key, value: JSON.stringify(to), updated_at: at, updated_by: actor.ctx.actorId });
        await auditService.record(actor.ctx, { action: 'settings.update', entityType: 'settings', metadata: { changes } }, trx);
      });
      this.cache = null;
    }
    return this.get();
  }

  /** Forgets cached values, e.g. after a database restore. */
  invalidate(): void {
    this.cache = null;
  }
}

export const settingsService = new SettingsService();
