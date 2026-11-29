import type { Request, RequestHandler } from 'express';
import { API_KEY_HEADER, type PermissionKey } from '@hle/shared';
import type { UserRow } from '../models/user.model.js';
import { apiKeyService } from '../services/api-key.service.js';
import { principalService } from '../services/principal.service.js';
import { settingsService } from '../services/settings.service.js';
import { tokenService } from '../services/token.service.js';
import { Errors } from '../utils/errors.js';

export function bearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
}

/** Requires a valid access token for a live session of an active user. */
export const authenticate: RequestHandler = async (req, _res, next) => {
  const token = bearerToken(req.header('authorization'));
  if (!token) throw Errors.unauthorized();
  const claims = tokenService.verifyAccessToken(token);
  const principal = await principalService.resolve(claims.sub, claims.sid);
  req.auth = principal;
  req.ctx = { ...req.ctx, actorId: principal.user.id, actorEmail: principal.user.email, sessionId: principal.sessionId };
  next();
};

/**
 * For the platform API: a signed-in user's access token, or an API key in the X-API-Key header.
 * Account endpoints (/auth) keep `authenticate`, so a key can never change its owner's password or
 * sessions.
 */
export const authenticateUserOrApiKey: RequestHandler = async (req, res, next) => {
  const key = req.header(API_KEY_HEADER);
  if (!key || req.header('authorization')) return authenticate(req, res, next);
  const { principal, apiKey } = await apiKeyService.authenticate(key, req.ctx);
  req.auth = principal;
  req.ctx = { ...req.ctx, actorId: principal.user.id, actorEmail: principal.user.email, sessionId: null, apiKey };
  next();
};

/**
 * Users who must change their password, or must set up two-step sign-in, may only reach the /auth
 * endpoints needed to do so. API keys are not held back by the two-step rule: it is about how
 * people sign in, and a key never signs in.
 */
export const requireAccountReady: RequestHandler = async (req, _res, next) => {
  if (req.auth) await assertAccountReady(req.auth.user, Boolean(req.ctx.apiKey));
  next();
};

/** Shared with the admin socket, so a held-back account gets no live data either. */
export async function assertAccountReady(user: UserRow, viaApiKey: boolean): Promise<void> {
  if (user.must_change_password) throw Errors.forbidden('You must change your password before continuing', 'PASSWORD_CHANGE_REQUIRED');
  if (!viaApiKey && !user.totp_enabled_at && (await settingsService.current()).requireTwoFactor) {
    throw Errors.forbidden('Set up two-step sign-in before continuing', 'TWO_FACTOR_SETUP_REQUIRED');
  }
}

/** Requires every listed permission. */
export function requirePermission(...permissions: PermissionKey[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) throw Errors.unauthorized();
    const missing = permissions.filter((p) => !req.auth!.permissions.has(p));
    if (missing.length) throw Errors.forbidden(`Missing permission: ${missing.join(', ')}`);
    next();
  };
}

export function requireAuthenticated(req: Request): NonNullable<Request['auth']> {
  if (!req.auth) throw Errors.unauthorized();
  return req.auth;
}
