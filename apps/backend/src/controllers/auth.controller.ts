import type { Request, Response } from 'express';
import { z } from 'zod';
import { API_PREFIX } from '@hle/shared';
import { env } from '../config/env.js';
import { CSRF_COOKIE } from '../middleware/csrf.js';
import { requireAuthenticated } from '../middleware/auth.js';
import { authService, type IssuedSession } from '../services/auth.service.js';
import { tokenService } from '../services/token.service.js';
import { twoFactorService } from '../services/two-factor.service.js';
import { parse } from '../utils/validation.js';

export const REFRESH_COOKIE = 'hle_rt';
const REFRESH_COOKIE_PATH = `${API_PREFIX}/auth`;

const loginSchema = z.object({
  email: z.string().trim().max(254).min(3),
  password: z.string().min(1).max(256),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: z.string().min(1).max(256),
});

const twoFactorLoginSchema = z.object({
  challengeToken: z.string().min(1).max(2048),
  code: z.string().trim().min(6).max(16),
});

const passwordSchema = z.object({ password: z.string().min(1).max(256) });
const codeSchema = z.object({ code: z.string().trim().min(6).max(16) });

const sessionIdSchema = z.object({ id: z.uuid() });

function setSessionCookies(res: Response, session: IssuedSession): void {
  const common = { secure: env.COOKIE_SECURE, sameSite: 'strict' as const, expires: session.refreshTokenExpiresAt };
  res.cookie(REFRESH_COOKIE, session.refreshToken, { ...common, httpOnly: true, path: REFRESH_COOKIE_PATH });
  res.cookie(CSRF_COOKIE, tokenService.generateCsrfToken(), { ...common, httpOnly: false, path: '/' });
}

function clearSessionCookies(res: Response): void {
  const common = { secure: env.COOKIE_SECURE, sameSite: 'strict' as const };
  res.clearCookie(REFRESH_COOKIE, { ...common, httpOnly: true, path: REFRESH_COOKIE_PATH });
  res.clearCookie(CSRF_COOKIE, { ...common, path: '/' });
}

function sessionBody(session: IssuedSession) {
  return { accessToken: session.accessToken, accessTokenExpiresAt: session.accessTokenExpiresAt, user: session.user };
}

export const authController = {
  async login(req: Request, res: Response) {
    const body = parse(loginSchema, req.body);
    const result = await authService.login(body.email, body.password, req.ctx);
    if ('twoFactorRequired' in result) {
      res.json(result);
      return;
    }
    setSessionCookies(res, result);
    res.json(sessionBody(result));
  },

  async loginTwoFactor(req: Request, res: Response) {
    const body = parse(twoFactorLoginSchema, req.body);
    const session = await authService.completeTwoFactor(body.challengeToken, body.code, req.ctx);
    setSessionCookies(res, session);
    res.json(sessionBody(session));
  },

  async twoFactorStatus(req: Request, res: Response) {
    res.json(await twoFactorService.status(requireAuthenticated(req).user.id));
  },

  async twoFactorSetup(req: Request, res: Response) {
    const auth = requireAuthenticated(req);
    res.json(await twoFactorService.beginSetup({ ...req.ctx, actorId: auth.user.id }, parse(passwordSchema, req.body).password));
  },

  async twoFactorEnable(req: Request, res: Response) {
    const auth = requireAuthenticated(req);
    res.json(await twoFactorService.confirmSetup({ ...req.ctx, actorId: auth.user.id }, parse(codeSchema, req.body).code));
  },

  async twoFactorDisable(req: Request, res: Response) {
    const auth = requireAuthenticated(req);
    await twoFactorService.disable({ ...req.ctx, actorId: auth.user.id }, parse(passwordSchema, req.body).password);
    res.status(204).end();
  },

  async recoveryCodes(req: Request, res: Response) {
    const auth = requireAuthenticated(req);
    res.json(await twoFactorService.regenerateRecoveryCodes({ ...req.ctx, actorId: auth.user.id }, parse(passwordSchema, req.body).password));
  },

  async refresh(req: Request, res: Response) {
    try {
      const session = await authService.refresh(req.cookies?.[REFRESH_COOKIE] as string | undefined, req.ctx);
      setSessionCookies(res, session);
      res.json(sessionBody(session));
    } catch (err) {
      // A concurrent refresh already rotated the cookie; keep it so the client can retry.
      if ((err as { code?: string }).code !== 'REFRESH_RACE') clearSessionCookies(res);
      throw err;
    }
  },

  async logout(req: Request, res: Response) {
    await authService.logout(req.cookies?.[REFRESH_COOKIE] as string | undefined, req.ctx);
    clearSessionCookies(res);
    res.status(204).end();
  },

  async logoutAll(req: Request, res: Response) {
    const auth = requireAuthenticated(req);
    const revoked = await authService.logoutEverywhere({ ...req.ctx, actorId: auth.user.id });
    clearSessionCookies(res);
    res.json({ revoked });
  },

  async me(req: Request, res: Response) {
    res.json(await authService.currentUser(requireAuthenticated(req).user.id));
  },

  async changePassword(req: Request, res: Response) {
    const auth = requireAuthenticated(req);
    const body = parse(changePasswordSchema, req.body);
    await authService.changePassword({ ...req.ctx, actorId: auth.user.id }, body.currentPassword, body.newPassword);
    res.json(await authService.currentUser(auth.user.id));
  },

  async sessions(req: Request, res: Response) {
    const auth = requireAuthenticated(req);
    res.json({ data: await authService.listSessions(auth.user.id, auth.sessionId) });
  },

  async revokeSession(req: Request, res: Response) {
    const auth = requireAuthenticated(req);
    const { id } = parse(sessionIdSchema, req.params);
    await authService.revokeSession(req.ctx, auth.user.id, id);
    res.status(204).end();
  },
};
