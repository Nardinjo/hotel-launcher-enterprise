import { db, type DbOrTrx } from '../database/knex.js';

const n = (row: { n?: number | string | null } | undefined) => Number(row?.n ?? 0);

/** Counts behind the security overview. */
export class SecurityRepository {
  constructor(private readonly conn: DbOrTrx = db) {}

  async users(nowIso: string): Promise<{ active: number; withTwoFactor: number; locked: number; mustChangePassword: number }> {
    const active = () => this.conn('users').where('status', 'active');
    const [all, mfa, locked, change] = await Promise.all([
      active().count<{ n: number }[]>({ n: '*' }).first(),
      active().whereNotNull('totp_enabled_at').count<{ n: number }[]>({ n: '*' }).first(),
      active().where('locked_until', '>', nowIso).count<{ n: number }[]>({ n: '*' }).first(),
      active().where('must_change_password', true).count<{ n: number }[]>({ n: '*' }).first(),
    ]);
    return { active: n(all), withTwoFactor: n(mfa), locked: n(locked), mustChangePassword: n(change) };
  }

  async signIns(sinceIso: string): Promise<{ succeeded: number; failed: number; lockouts: number; topFailedIps: { ip: string; failures: number }[] }> {
    const since = () => this.conn('audit_logs').where('occurred_at', '>=', sinceIso);
    const [ok, failed, locks, ips] = await Promise.all([
      since().where({ action: 'auth.login', outcome: 'success' }).count<{ n: number }[]>({ n: '*' }).first(),
      since().where({ action: 'auth.login', outcome: 'failure' }).count<{ n: number }[]>({ n: '*' }).first(),
      since().where({ action: 'auth.account_locked' }).count<{ n: number }[]>({ n: '*' }).first(),
      since()
        .where({ action: 'auth.login', outcome: 'failure' })
        .whereNotNull('ip_address')
        .select('ip_address as ip')
        .count({ failures: '*' })
        .groupBy('ip_address')
        .orderBy([{ column: 'failures', order: 'desc' }, { column: 'ip', order: 'asc' }])
        .limit(5)
        .then((rows) => rows as unknown as { ip: string; failures: number | string }[]),
    ]);
    return { succeeded: n(ok), failed: n(failed), lockouts: n(locks), topFailedIps: ips.map((r) => ({ ip: r.ip, failures: Number(r.failures) })) };
  }

  async activeSessions(nowIso: string): Promise<number> {
    const row = await this.conn('refresh_tokens').whereNull('revoked_at').andWhere('expires_at', '>', nowIso).countDistinct<{ n: number }[]>({ n: 'family_id' }).first();
    return n(row);
  }

  async apiKeys(nowIso: string, in30DaysIso: string): Promise<{ active: number; expiringIn30Days: number; neverExpire: number }> {
    const active = () => this.conn('api_keys').whereNull('revoked_at').andWhere((w) => w.whereNull('expires_at').orWhere('expires_at', '>', nowIso));
    const [all, soon, never] = await Promise.all([
      active().count<{ n: number }[]>({ n: '*' }).first(),
      active().where('expires_at', '<=', in30DaysIso).count<{ n: number }[]>({ n: '*' }).first(),
      active().whereNull('expires_at').count<{ n: number }[]>({ n: '*' }).first(),
    ]);
    return { active: n(all), expiringIn30Days: n(soon), neverExpire: n(never) };
  }
}
