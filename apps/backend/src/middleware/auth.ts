import type { Request, RequestHandler } from 'express';
import { API_KEY_HEADER, type PermissionKey } from '@hle/shared';
import { apiKeyService } from '../services/api-key.service.js';
import { principalService } from '../services/principal.service.js';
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

/** Users flagged to change their password may only reach the endpoints needed to do so. */
export const requirePasswordCurrent: RequestHandler = (req, _res, next) => {
  if (req.auth?.user.must_change_password) {
    throw Errors.forbidden('You must change your password before continuing');
  }
  next();
};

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
