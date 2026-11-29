import type { Request, RequestHandler } from 'express';
import type { PermissionKey } from '@hle/shared';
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
