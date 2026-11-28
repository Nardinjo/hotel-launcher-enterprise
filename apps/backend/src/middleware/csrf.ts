import { timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { Errors } from '../utils/errors.js';

export const CSRF_COOKIE = 'hle_csrf';
export const CSRF_HEADER = 'x-csrf-token';

/**
 * Double-submit check for endpoints authenticated by the refresh-token cookie. A cross-site page
 * cannot read the CSRF cookie, so it cannot echo it in the header.
 */
export const requireCsrf: RequestHandler = (req, _res, next) => {
  const cookie = req.cookies?.[CSRF_COOKIE] as string | undefined;
  const header = req.header(CSRF_HEADER);
  if (!cookie || !header) throw Errors.forbidden('Missing CSRF token');
  const a = Buffer.from(cookie);
  const b = Buffer.from(header);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw Errors.forbidden('Invalid CSRF token');
  next();
};
