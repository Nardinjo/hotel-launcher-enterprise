import type { Request } from 'express';
import { ipKeyGenerator, rateLimit, type Options } from 'express-rate-limit';
import { env } from '../config/env.js';
import { Errors } from '../utils/errors.js';

const handler: Options['handler'] = (_req, _res, next) => next(Errors.tooManyRequests());
const skip = () => env.NODE_ENV === 'test';

/**
 * Requests are limited per caller, not per address: a hotel's TVs and its staff usually share one
 * public address, so a per-address limit would throttle a whole hotel at once.
 */

/** Failed requests per address, across the whole API: guessing tokens, device secrets or URLs. */
export const failureLimiter = rateLimit({ windowMs: 60_000, limit: 600, skipSuccessfulRequests: true, standardHeaders: 'draft-8', legacyHeaders: false, handler, skip });

/** Requests before sign-in (sign-in itself, public settings) per address. */
export const publicLimiter = rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false, handler, skip });

/** The key a signed-in caller is counted under: the API key, or the user. */
export const callerKey = (req: Request): string => (req.ctx?.apiKey ? `key:${req.ctx.apiKey.id}` : req.auth ? `user:${req.auth.user.id}` : `ip:${ipKeyGenerator(req.ip ?? '')}`);

/** Signed-in users and API keys: 600 requests a minute each. Runs after authentication. */
export const userLimiter = rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false, handler, skip, keyGenerator: callerKey });

/** Each enrolled TV: 120 requests a minute, well above what the launcher sends. Runs after device authentication. */
export const deviceLimiter = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler,
  skip,
  keyGenerator: (req) => (req.deviceId ? `device:${req.deviceId}` : `ip:${ipKeyGenerator(req.ip ?? '')}`),
});

/** Login attempts per IP. Per-account lockout is enforced separately in AuthService. */
export const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false, handler, skip });

export const refreshLimiter = rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false, handler, skip });

/** Enrolment attempts per IP: makes guessing enrolment codes impractical. */
/** TVs in a hotel usually enroll from one NAT address, so this is generous; codes are 50 bits so guessing is not practical. */
export const deviceRegistrationLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 300, standardHeaders: 'draft-8', legacyHeaders: false, handler, skip });

/**
 * Password and two-step sign-in changes per signed-in user (or IP before sign-in): stops a stolen
 * session from guessing the password behind these forms.
 */
export const sensitiveLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler,
  skip,
  keyGenerator: (req) => (req.auth ? `user:${req.auth.user.id}` : `ip:${ipKeyGenerator(req.ip ?? '')}`),
});

/**
 * A TV waiting to be added polls every few seconds: counted per waiting TV (by the id it sends),
 * so a hotel's TVs behind one address are not throttled together.
 */
export const pairingStatusLimiter = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler,
  skip,
  keyGenerator: (req) => {
    const id = /^Pending ([0-9a-fA-F-]{36}):/.exec(req.headers.authorization ?? '')?.[1];
    return id ? `pending:${id.toLowerCase()}` : `ip:${ipKeyGenerator(req.ip ?? '')}`;
  },
});
