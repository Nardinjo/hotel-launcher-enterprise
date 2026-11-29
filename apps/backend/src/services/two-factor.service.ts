import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { TWO_FACTOR_CHALLENGE_SECONDS, normaliseSecondFactor, type RecoveryCodes, type TwoFactorSetup, type TwoFactorStatus } from '@hle/shared';
import { env } from '../config/env.js';
import { db } from '../database/knex.js';
import type { UserRow } from '../models/user.model.js';
import { TwoFactorRepository } from '../repositories/two-factor.repository.js';
import { UserRepository } from '../repositories/user.repository.js';
import { eventBus } from '../realtime/event-bus.js';
import { secretBox } from '../security/secret-box.js';
import { hashRecoveryCode, matchTotp, newRecoveryCodes, newTotpSecret, otpauthUrl } from '../security/totp.js';
import { Errors } from '../utils/errors.js';
import { nowIso, toIso, toIsoRequired } from '../utils/time.js';
import { auditService } from './audit.service.js';
import { passwordService } from './password.service.js';
import type { RequestContext } from './request-context.js';
import { settingsService } from './settings.service.js';
import { verifyWithRotation } from './token.service.js';

const CHALLENGE_AUDIENCE = 'hle-2fa';

type Ctx = RequestContext & { actorId: string };

export class TwoFactorService {
  constructor(
    private readonly repo = new TwoFactorRepository(),
    private readonly users = new UserRepository(),
  ) {}

  private async user(userId: string): Promise<UserRow> {
    const row = await this.users.findById(userId);
    if (!row) throw Errors.notFound('User');
    return row;
  }

  private async assertPassword(user: UserRow, password: string, ctx: Ctx, action: string): Promise<void> {
    if (await passwordService.verify(user.password_hash, password)) return;
    await auditService.recordSafe(ctx, { action, outcome: 'failure', entityType: 'user', entityId: user.id, metadata: { reason: 'bad_password' } });
    throw Errors.validation([{ path: 'password', message: 'The password is not correct' }]);
  }

  async status(userId: string): Promise<TwoFactorStatus> {
    const user = await this.user(userId);
    return {
      enabled: Boolean(user.totp_enabled_at),
      enabledAt: toIso(user.totp_enabled_at ?? null),
      recoveryCodesLeft: user.totp_enabled_at ? await this.repo.recoveryCodesLeft(userId) : 0,
      required: (await settingsService.current()).requireTwoFactor,
    };
  }

  /** Step 1 of turning it on: a new secret for the authenticator app, kept until it is confirmed. */
  async beginSetup(ctx: Ctx, password: string): Promise<TwoFactorSetup> {
    const user = await this.user(ctx.actorId);
    if (user.totp_enabled_at) throw Errors.conflict('Two-step sign-in is already on. Turn it off first to move it to a new device.');
    await this.assertPassword(user, password, ctx, 'auth.two_factor_enable');
    const secret = newTotpSecret();
    await this.repo.setPendingSecret(user.id, secretBox.seal(secret));
    return { secret, otpauthUrl: otpauthUrl(secret, user.email, (await settingsService.current()).platformName) };
  }

  /** Step 2: the first code from the app proves it was set up; returns the recovery codes, shown once. */
  async confirmSetup(ctx: Ctx, code: string): Promise<RecoveryCodes> {
    const user = await this.user(ctx.actorId);
    if (user.totp_enabled_at) throw Errors.conflict('Two-step sign-in is already on');
    const pending = secretBox.open(user.totp_pending_secret ?? null);
    if (!pending) throw Errors.conflict('Start the set-up again: no authenticator is waiting to be confirmed');
    const step = matchTotp(pending, normaliseSecondFactor(code), null);
    if (step === null) throw Errors.validation([{ path: 'code', message: 'That code is not right. Check the time on your phone and try the newest code.' }]);
    const codes = newRecoveryCodes();
    const now = nowIso();
    await db.transaction(async (trx) => {
      const repo = new TwoFactorRepository(trx);
      await repo.enable(user.id, secretBox.seal(pending), step, now);
      await repo.replaceRecoveryCodes(user.id, codes.map((c) => hashRecoveryCode(normaliseSecondFactor(c))), now);
      await auditService.record(ctx, { action: 'auth.two_factor_enable', entityType: 'user', entityId: user.id }, trx);
    });
    eventBus.emit('user.access_changed', { userId: user.id });
    return { recoveryCodes: codes };
  }

  async disable(ctx: Ctx, password: string): Promise<void> {
    const user = await this.user(ctx.actorId);
    if (!user.totp_enabled_at) return;
    if ((await settingsService.current()).requireTwoFactor) throw Errors.forbidden('Two-step sign-in is required for every user on this platform');
    await this.assertPassword(user, password, ctx, 'auth.two_factor_disable');
    await db.transaction(async (trx) => {
      await new TwoFactorRepository(trx).disable(user.id, nowIso());
      await auditService.record(ctx, { action: 'auth.two_factor_disable', entityType: 'user', entityId: user.id }, trx);
    });
    eventBus.emit('user.access_changed', { userId: user.id });
  }

  async regenerateRecoveryCodes(ctx: Ctx, password: string): Promise<RecoveryCodes> {
    const user = await this.user(ctx.actorId);
    if (!user.totp_enabled_at) throw Errors.conflict('Turn on two-step sign-in first');
    await this.assertPassword(user, password, ctx, 'auth.recovery_codes_regenerate');
    const codes = newRecoveryCodes();
    await db.transaction(async (trx) => {
      await new TwoFactorRepository(trx).replaceRecoveryCodes(user.id, codes.map((c) => hashRecoveryCode(normaliseSecondFactor(c))), nowIso());
      await auditService.record(ctx, { action: 'auth.recovery_codes_regenerate', entityType: 'user', entityId: user.id }, trx);
    });
    return { recoveryCodes: codes };
  }

  // ---- Sign-in ----

  /** A short-lived token proving the password step passed; the second step exchanges it for a session. */
  issueChallenge(user: UserRow): { challengeToken: string; expiresAt: string } {
    const challengeToken = jwt.sign({ typ: '2fa', pwc: toIsoRequired(user.password_changed_at) }, env.JWT_ACCESS_SECRET, {
      algorithm: 'HS256',
      subject: user.id,
      issuer: env.JWT_ISSUER,
      audience: CHALLENGE_AUDIENCE,
      jwtid: randomUUID(),
      expiresIn: TWO_FACTOR_CHALLENGE_SECONDS,
    });
    return { challengeToken, expiresAt: new Date(Date.now() + TWO_FACTOR_CHALLENGE_SECONDS * 1000).toISOString() };
  }

  /** The user a challenge was issued to; refused when expired, forged, or the password changed since. */
  async challengeUser(token: string): Promise<UserRow> {
    let payload: jwt.JwtPayload | string;
    try {
      payload = verifyWithRotation(token, CHALLENGE_AUDIENCE);
    } catch (err) {
      if (err instanceof jwt.TokenExpiredError) throw Errors.unauthorized('The sign-in took too long. Enter your password again.', 'CHALLENGE_EXPIRED');
      throw Errors.unauthorized('Enter your password again', 'INVALID_CHALLENGE');
    }
    if (typeof payload === 'string' || payload.typ !== '2fa' || !payload.sub) throw Errors.unauthorized('Enter your password again', 'INVALID_CHALLENGE');
    const user = await this.users.findById(payload.sub);
    if (!user || !user.totp_enabled_at || toIsoRequired(user.password_changed_at) !== payload.pwc) throw Errors.unauthorized('Enter your password again', 'INVALID_CHALLENGE');
    return user;
  }

  /** Checks an authenticator code or an unused recovery code, and uses it up. */
  async verify(user: UserRow, input: string, now = Date.now()): Promise<'totp' | 'recovery' | null> {
    const code = normaliseSecondFactor(input);
    const secret = secretBox.open(user.totp_secret ?? null);
    if (!secret) return null;
    if (/^\d{6}$/.test(code)) {
      const last = user.totp_last_step === null || user.totp_last_step === undefined ? null : Number(user.totp_last_step);
      const step = matchTotp(secret, code, last, now);
      return step !== null && (await this.repo.claimStep(user.id, step)) ? 'totp' : null;
    }
    if (/^[a-z2-7]{10}$/.test(code)) return (await this.repo.useRecoveryCode(user.id, hashRecoveryCode(code), nowIso())) ? 'recovery' : null;
    return null;
  }

  recoveryCodesLeft(userId: string): Promise<number> {
    return this.repo.recoveryCodesLeft(userId);
  }
}

export const twoFactorService = new TwoFactorService();
