import { randomUUID } from 'node:crypto';
import type { CurrentUser, LoginResponse, PermissionKey, Session, TwoFactorChallenge } from '@hle/shared';
import { db } from '../database/knex.js';
import type { RefreshTokenRow } from '../models/refresh-token.model.js';
import { toUser, type UserRow } from '../models/user.model.js';
import { RefreshTokenRepository } from '../repositories/refresh-token.repository.js';
import { UserRepository } from '../repositories/user.repository.js';
import { eventBus } from '../realtime/event-bus.js';
import { AppError, Errors } from '../utils/errors.js';
import { nowIso, toIsoRequired } from '../utils/time.js';
import { auditService, type AuditService } from './audit.service.js';
import { passwordService } from './password.service.js';
import { settingsService } from './settings.service.js';
import type { RequestContext } from './request-context.js';
import { tokenService } from './token.service.js';
import { twoFactorService } from './two-factor.service.js';

/** A rotated token presented again within this window is treated as a concurrent refresh, not theft. */
const ROTATION_GRACE_MS = 15_000;

export interface IssuedSession extends LoginResponse {
  refreshToken: string;
  refreshTokenExpiresAt: Date;
  sessionId: string;
}

const invalidCredentials = () => Errors.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');

export class AuthService {
  constructor(
    private readonly users = new UserRepository(),
    private readonly tokens = new RefreshTokenRepository(),
    private readonly audit: AuditService = auditService,
  ) {}

  async currentUser(userId: string): Promise<CurrentUser> {
    const row = await this.users.findById(userId);
    if (!row) throw Errors.notFound('User');
    const roles = (await this.users.rolesForUsers([userId])).get(userId) ?? [];
    const hotels = (await this.users.hotelsForUsers([userId])).get(userId) ?? [];
    const permissions = (await this.users.permissionsForUser(userId)) as PermissionKey[];
    const user = toUser(row, roles, hotels);
    return { ...user, permissions, mustSetUpTwoFactor: !user.twoFactorEnabled && (await settingsService.current()).requireTwoFactor };
  }

  private loginFailure(ctx: RequestContext, email: string, user: UserRow | undefined) {
    return async (reason: string, err: AppError = invalidCredentials()) => {
      await this.audit.recordSafe(ctx, {
        action: 'auth.login',
        outcome: 'failure',
        actorId: user?.id ?? null,
        actorEmail: email,
        ...(user ? { entityType: 'user', entityId: user.id } : {}),
        metadata: { reason },
      });
      return err;
    };
  }

  /** Counts a wrong password or code towards the lockout. */
  private async countFailure(user: UserRow, ctx: RequestContext): Promise<void> {
    const attempts = user.failed_login_attempts + 1;
    const rules = await settingsService.current();
    if (attempts >= rules.maxFailedLogins) {
      const lockedUntil = new Date(Date.now() + rules.lockoutMinutes * 60_000).toISOString();
      await this.users.update(user.id, { failed_login_attempts: 0, locked_until: lockedUntil, updated_at: nowIso() });
      await this.audit.recordSafe(ctx, {
        action: 'auth.account_locked',
        outcome: 'success',
        actorId: user.id,
        actorEmail: user.email,
        entityType: 'user',
        entityId: user.id,
        metadata: { attempts, lockedUntil },
      });
    } else {
      await this.users.update(user.id, { failed_login_attempts: attempts });
    }
  }

  private isLocked(user: UserRow): boolean {
    return Boolean(user.locked_until && new Date(user.locked_until).getTime() > Date.now());
  }

  private lockedError(user: UserRow): AppError {
    return Errors.locked(`Account is temporarily locked. Try again after ${toIsoRequired(user.locked_until!)}.`);
  }

  /**
   * Checks the password. Accounts with two-step sign-in get a challenge to answer with a code
   * (`completeTwoFactor`); others get a session straight away.
   */
  async login(emailInput: string, password: string, ctx: RequestContext): Promise<IssuedSession | TwoFactorChallenge> {
    const email = emailInput.trim().toLowerCase();
    const user = await this.users.findByEmail(email);
    const fail = this.loginFailure(ctx, email, user);

    if (!user) {
      await passwordService.verifyAgainstDummy(password);
      throw await fail('unknown_email');
    }
    if (this.isLocked(user)) throw await fail('locked', this.lockedError(user));

    const valid = await passwordService.verify(user.password_hash, password);
    if (!valid) {
      await this.countFailure(user, ctx);
      throw await fail('bad_password');
    }
    if (user.status !== 'active') throw await fail('disabled', Errors.unauthorized('This account has been disabled', 'ACCOUNT_DISABLED'));
    if (passwordService.needsRehash(user.password_hash)) await this.users.update(user.id, { password_hash: await passwordService.hash(password) });

    if (user.totp_enabled_at) return { twoFactorRequired: true, ...twoFactorService.issueChallenge(user) };
    return this.completeLogin(user, ctx, {});
  }

  /** The second step: an authenticator or recovery code for the challenge from `login`. */
  async completeTwoFactor(challengeToken: string, code: string, ctx: RequestContext): Promise<IssuedSession> {
    const user = await twoFactorService.challengeUser(challengeToken);
    const fail = this.loginFailure(ctx, user.email, user);
    if (this.isLocked(user)) throw await fail('locked', this.lockedError(user));
    if (user.status !== 'active') throw await fail('disabled', Errors.unauthorized('This account has been disabled', 'ACCOUNT_DISABLED'));
    const method = await twoFactorService.verify(user, code);
    if (!method) {
      await this.countFailure(user, ctx);
      throw await fail('bad_second_factor', Errors.unauthorized('That code is not right', 'INVALID_CODE'));
    }
    const session = await this.completeLogin(user, ctx, { secondFactor: method });
    if (method === 'recovery') {
      await this.audit.record(
        { ...ctx, actorId: user.id, actorEmail: user.email, sessionId: session.sessionId },
        { action: 'auth.recovery_code_used', entityType: 'user', entityId: user.id, metadata: { codesLeft: await twoFactorService.recoveryCodesLeft(user.id) } },
      );
    }
    return session;
  }

  private async completeLogin(user: UserRow, ctx: RequestContext, metadata: Record<string, unknown>): Promise<IssuedSession> {
    await this.users.update(user.id, { failed_login_attempts: 0, locked_until: null, last_login_at: nowIso() });
    const session = await this.issueSession(user.id, randomUUID(), ctx);
    await this.audit.record(
      { ...ctx, actorId: user.id, actorEmail: user.email, sessionId: session.sessionId },
      { action: 'auth.login', entityType: 'user', entityId: user.id, metadata: { sessionId: session.sessionId, ...metadata } },
    );
    return session;
  }

  private async issueSession(userId: string, familyId: string, ctx: RequestContext, previous?: RefreshTokenRow): Promise<IssuedSession> {
    const refresh = tokenService.generateRefreshToken();
    const now = new Date();
    const refreshTokenExpiresAt = new Date(now.getTime() + (await settingsService.current()).sessionDays * 86_400_000);
    const row: RefreshTokenRow = {
      id: randomUUID(),
      user_id: userId,
      family_id: familyId,
      token_hash: refresh.hash,
      expires_at: refreshTokenExpiresAt.toISOString(),
      created_at: now.toISOString(),
      last_used_at: now.toISOString(),
      revoked_at: null,
      revoked_reason: null,
      replaced_by_id: null,
      user_agent: ctx.userAgent?.slice(0, 512) ?? null,
      ip_address: ctx.ipAddress,
    };

    await db.transaction(async (trx) => {
      const repo = this.tokens.withTransaction(trx);
      if (previous) {
        const updated = await repo.markRotated(previous.id, row.id);
        if (updated !== 1) throw Errors.unauthorized('Refresh token already used', 'REFRESH_RACE');
      }
      await repo.insert(row);
    });

    const access = tokenService.signAccessToken(userId, familyId);
    return {
      accessToken: access.token,
      accessTokenExpiresAt: access.expiresAt.toISOString(),
      user: await this.currentUser(userId),
      refreshToken: refresh.raw,
      refreshTokenExpiresAt,
      sessionId: familyId,
    };
  }

  async refresh(rawToken: string | undefined, ctx: RequestContext): Promise<IssuedSession> {
    if (!rawToken) throw Errors.unauthorized('No refresh token', 'INVALID_REFRESH_TOKEN');
    const token = await this.tokens.findByHash(tokenService.hashRefreshToken(rawToken));
    if (!token) throw Errors.unauthorized('Invalid refresh token', 'INVALID_REFRESH_TOKEN');

    if (token.revoked_at) {
      const revokedAgo = Date.now() - new Date(token.revoked_at).getTime();
      if (token.revoked_reason === 'rotated' && revokedAgo <= ROTATION_GRACE_MS) {
        throw Errors.unauthorized('Session was refreshed by a concurrent request', 'REFRESH_RACE');
      }
      if (token.revoked_reason === 'rotated') {
        const revoked = await this.tokens.revokeFamily(token.family_id, 'reuse_detected');
        eventBus.emit('session.revoked', { userId: token.user_id, familyId: token.family_id, reason: 'reuse_detected' });
        await this.audit.recordSafe(ctx, {
          action: 'auth.refresh_token_reuse',
          outcome: 'failure',
          actorId: token.user_id,
          actorEmail: null,
          entityType: 'session',
          entityId: token.family_id,
          metadata: { revokedTokens: revoked },
        });
      }
      throw Errors.unauthorized('Session has ended', 'SESSION_REVOKED');
    }

    if (new Date(token.expires_at).getTime() <= Date.now()) throw Errors.unauthorized('Session expired', 'SESSION_EXPIRED');

    const user = await this.users.findById(token.user_id);
    if (!user || user.status !== 'active') {
      await this.tokens.revokeFamily(token.family_id, 'user_inactive');
      throw Errors.unauthorized('This account has been disabled', 'ACCOUNT_DISABLED');
    }

    return this.issueSession(user.id, token.family_id, ctx, token);
  }

  async logout(rawToken: string | undefined, ctx: RequestContext): Promise<void> {
    if (!rawToken) return;
    const token = await this.tokens.findByHash(tokenService.hashRefreshToken(rawToken));
    if (!token) return;
    await this.tokens.revokeFamily(token.family_id, 'logout');
    eventBus.emit('session.revoked', { userId: token.user_id, familyId: token.family_id, reason: 'logout' });
    const user = await this.users.findById(token.user_id);
    await this.audit.record(
      { ...ctx, actorId: token.user_id, actorEmail: user?.email ?? null },
      { action: 'auth.logout', entityType: 'session', entityId: token.family_id },
    );
  }

  async logoutEverywhere(ctx: RequestContext & { actorId: string }): Promise<number> {
    const count = await this.tokens.revokeAllForUser(ctx.actorId, 'logout_all');
    eventBus.emit('session.revoked', { userId: ctx.actorId, reason: 'logout_all' });
    await this.audit.record(ctx, { action: 'auth.logout_all', entityType: 'user', entityId: ctx.actorId, metadata: { revokedTokens: count } });
    return count;
  }

  async changePassword(ctx: RequestContext & { actorId: string }, currentPassword: string, newPassword: string): Promise<void> {
    const user = await this.users.findById(ctx.actorId);
    if (!user) throw Errors.notFound('User');
    if (!(await passwordService.verify(user.password_hash, currentPassword))) {
      await this.audit.recordSafe(ctx, { action: 'auth.password_change', outcome: 'failure', entityType: 'user', entityId: user.id, metadata: { reason: 'bad_current_password' } });
      throw Errors.badRequest('Current password is incorrect');
    }
    await passwordService.assertPolicy(newPassword);
    if (await passwordService.verify(user.password_hash, newPassword)) throw Errors.badRequest('New password must differ from the current password');

    const hash = await passwordService.hash(newPassword);
    const now = nowIso();
    await db.transaction(async (trx) => {
      await this.users.withTransaction(trx).update(user.id, { password_hash: hash, must_change_password: false, password_changed_at: now, updated_at: now });
      await this.tokens.withTransaction(trx).revokeAllForUser(user.id, 'password_changed', ctx.sessionId ?? undefined);
      await this.audit.record(ctx, { action: 'auth.password_change', entityType: 'user', entityId: user.id }, trx);
    });
    eventBus.emit('user.access_changed', { userId: user.id });
  }

  async listSessions(userId: string, currentSessionId: string | null): Promise<Session[]> {
    const live = await this.tokens.activeForUser(userId);
    const started = await this.tokens.familyStartedAt(live.map((t) => t.family_id));
    return live.map((t) => ({
      id: t.family_id,
      userAgent: t.user_agent,
      ipAddress: t.ip_address,
      createdAt: toIsoRequired(started.get(t.family_id) ?? t.created_at),
      lastUsedAt: toIsoRequired(t.last_used_at),
      expiresAt: toIsoRequired(t.expires_at),
      current: t.family_id === currentSessionId,
    }));
  }

  async revokeSession(ctx: RequestContext, userId: string, sessionId: string): Promise<void> {
    const live = await this.tokens.activeForUser(userId);
    if (!live.some((t) => t.family_id === sessionId)) throw Errors.notFound('Session');
    await this.tokens.revokeFamily(sessionId, 'revoked_by_user');
    eventBus.emit('session.revoked', { userId, familyId: sessionId, reason: 'revoked' });
    await this.audit.record(ctx, { action: 'auth.session_revoke', entityType: 'session', entityId: sessionId, metadata: { userId } });
  }
}

export const authService = new AuthService();
