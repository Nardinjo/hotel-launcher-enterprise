import { ipKeyGenerator, rateLimit, type Options } from 'express-rate-limit';
import { env } from '../config/env.js';
import { Errors } from '../utils/errors.js';

const handler: Options['handler'] = (_req, _res, next) => next(Errors.tooManyRequests());
const skip = () => env.NODE_ENV === 'test';

/** Global API limiter per client IP. */
export const apiLimiter = rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false, handler, skip });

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
