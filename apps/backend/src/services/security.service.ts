import type { SecurityCheck, SecurityOverview } from '@hle/shared';
import { corsOrigins, env, httpsEnforced, weakSecret } from '../config/env.js';
import { db } from '../database/knex.js';
import { SecurityRepository } from '../repositories/security.repository.js';
import { encryptionStatus } from '../security/encrypted-columns.js';
import { encryptionKeySource, secretBox } from '../security/secret-box.js';
import { auditChainService } from './audit-chain.service.js';
import { backupService } from './backup.service.js';
import { settingsService } from './settings.service.js';

const DAY = 86_400_000;
const isLocal = (origin: string) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);

/** The security overview: configuration checks and who signs in how. */
export class SecurityService {
  constructor(private readonly repo = new SecurityRepository()) {}

  async overview(now = new Date()): Promise<SecurityOverview> {
    const nowIso = now.toISOString();
    await auditChainService.sealPending();
    const [settings, users, signIns, sessions, apiKeys, stored, audit, backups] = await Promise.all([
      settingsService.current(),
      this.repo.users(nowIso),
      this.repo.signIns(new Date(now.getTime() - DAY).toISOString()),
      this.repo.activeSessions(nowIso),
      this.repo.apiKeys(nowIso, new Date(now.getTime() + 30 * DAY).toISOString()),
      encryptionStatus(db),
      auditChainService.verify(),
      backupService.summary(),
    ]);
    const production = env.NODE_ENV === 'production';
    const checks: SecurityCheck[] = [];
    const add = (id: string, title: string, status: SecurityCheck['status'], detail: string) => checks.push({ id, title, status, detail });

    add('https', 'HTTPS', httpsEnforced() ? 'ok' : production ? 'problem' : 'warning',
      httpsEnforced() ? 'Plain HTTP is refused, and browsers are told to use HTTPS only.' : 'Plain HTTP is accepted. Set FORCE_HTTPS=true (the default in production) once HTTPS is set up.');
    if (httpsEnforced() && env.TRUST_PROXY === 0) add('proxy', 'Reverse proxy', 'warning', 'HTTPS is enforced but TRUST_PROXY is 0. Behind Nginx or a load balancer, set TRUST_PROXY to the number of proxies so the original scheme and client address are known.');
    add('cookies', 'Sign-in cookies', env.COOKIE_SECURE ? 'ok' : production ? 'problem' : 'warning',
      env.COOKIE_SECURE ? 'Sent over HTTPS only, not readable by scripts, same site only.' : 'COOKIE_SECURE is off, so the sign-in cookie can travel over plain HTTP.');
    const wideOrigins = corsOrigins.filter((o) => !o.startsWith('https://') && !isLocal(o));
    add('cors', 'Allowed web addresses', wideOrigins.length ? 'warning' : 'ok',
      wideOrigins.length ? `These allowed origins are not HTTPS: ${wideOrigins.join(', ')}.` : `The API answers browsers only from ${corsOrigins.join(', ') || 'no other site'}.`);
    add('jwt', 'Token signing key', weakSecret(env.JWT_ACCESS_SECRET) ? 'problem' : 'ok',
      weakSecret(env.JWT_ACCESS_SECRET) ? 'JWT_ACCESS_SECRET looks like a placeholder. Generate one with openssl rand -base64 48.' : env.JWT_ACCESS_SECRET_PREVIOUS ? 'Strong. A previous key is still accepted until its tokens expire; remove JWT_ACCESS_SECRET_PREVIOUS after an hour.' : 'Strong random key.');
    const encryptionProblem = stored.unreadable > 0 || stored.plain > 0;
    add('encryption', 'Stored secrets', encryptionProblem ? 'problem' : encryptionKeySource === 'derived' ? 'warning' : 'ok',
      stored.unreadable ? `${stored.unreadable} stored secrets use a key this server does not have. Add it to DATA_ENCRYPTION_PREVIOUS_KEYS.`
        : stored.plain ? `${stored.plain} stored secrets are not encrypted yet; they are encrypted on the next start.`
          : encryptionKeySource === 'derived' ? 'Encrypted with a key derived from the token secret. Set DATA_ENCRYPTION_KEY (required in production).'
            : `Webhook addresses, signing keys, Wi-Fi passwords and authenticator secrets are encrypted (AES-256-GCM, key ${secretBox.currentKeyId}).`);
    const withoutMfa = users.active - users.withTwoFactor;
    add('two_factor', 'Two-step sign-in', settings.requireTwoFactor ? 'ok' : withoutMfa > 0 ? 'warning' : 'ok',
      settings.requireTwoFactor ? 'Required for every user.' : withoutMfa > 0 ? `${withoutMfa} of ${users.active} active users sign in with a password only. Consider requiring two-step sign-in in System settings.` : 'Every active user has it turned on.');
    add('audit', 'Audit log integrity', audit.ok ? 'ok' : 'problem',
      audit.ok ? `${audit.sealed.toLocaleString('en')} entries checked; none changed or removed.` : `The entry #${audit.brokenAt!.seq} (${audit.brokenAt!.occurredAt}) ${audit.brokenAt!.reason === 'changed' ? 'was changed' : 'does not follow the one before: entries were removed'}.`);
    const backupAge = backups.lastAt ? now.getTime() - Date.parse(backups.lastAt) : null;
    add('backups', 'Backups', backupAge !== null && backupAge <= 2 * DAY ? 'ok' : 'warning',
      backupAge === null ? 'No backup yet. Take one on the Backups page.' : backupAge <= 2 * DAY ? 'A backup was taken in the last two days.' : 'The newest backup is more than two days old.');
    add('api_keys', 'API keys', apiKeys.neverExpire > 0 ? 'warning' : 'ok',
      apiKeys.neverExpire > 0 ? `${apiKeys.neverExpire} active keys never expire. Prefer keys that expire, and rotate them.` : `${apiKeys.active} active keys, all with an expiry date.`);

    return {
      checks,
      users: { ...users, requireTwoFactor: settings.requireTwoFactor },
      signIns: { succeeded24h: signIns.succeeded, failed24h: signIns.failed, lockouts24h: signIns.lockouts, topFailedIps: signIns.topFailedIps },
      sessions: { active: sessions },
      apiKeys,
      encryption: { keyId: secretBox.currentKeyId, source: encryptionKeySource, ...stored },
      audit,
    };
  }
}

export const securityService = new SecurityService();
