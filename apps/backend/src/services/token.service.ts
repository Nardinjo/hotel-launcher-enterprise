import { createHash, randomBytes, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { Errors } from '../utils/errors.js';

export interface AccessTokenClaims {
  sub: string;
  sid: string;
  jti: string;
  typ: 'access';
}

const AUDIENCE = 'hle-admin';

/**
 * Verifies with the current secret, then with JWT_ACCESS_SECRET_PREVIOUS, so rotating the secret
 * does not sign everyone out: tokens signed before the rotation work until they expire.
 */
export function verifyWithRotation(token: string, audience: string): jwt.JwtPayload | string {
  const options: jwt.VerifyOptions = { algorithms: ['HS256'], issuer: env.JWT_ISSUER, audience };
  try {
    return jwt.verify(token, env.JWT_ACCESS_SECRET, options);
  } catch (err) {
    if (!env.JWT_ACCESS_SECRET_PREVIOUS || !(err instanceof jwt.JsonWebTokenError) || err.message !== 'invalid signature') throw err;
    return jwt.verify(token, env.JWT_ACCESS_SECRET_PREVIOUS, options);
  }
}

export const tokenService = {
  signAccessToken(userId: string, sessionId: string): { token: string; expiresAt: Date } {
    const expiresAt = new Date(Date.now() + env.ACCESS_TOKEN_TTL_SECONDS * 1000);
    const token = jwt.sign({ sid: sessionId, typ: 'access' }, env.JWT_ACCESS_SECRET, {
      algorithm: 'HS256',
      subject: userId,
      issuer: env.JWT_ISSUER,
      audience: AUDIENCE,
      jwtid: randomUUID(),
      expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
    });
    return { token, expiresAt };
  },

  verifyAccessToken(token: string): AccessTokenClaims {
    try {
      const payload = verifyWithRotation(token, AUDIENCE);
      if (typeof payload === 'string' || payload.typ !== 'access' || !payload.sub || typeof payload.sid !== 'string') {
        throw Errors.unauthorized('Invalid access token', 'INVALID_TOKEN');
      }
      return { sub: payload.sub, sid: payload.sid, jti: String(payload.jti), typ: 'access' };
    } catch (err) {
      if (err instanceof jwt.TokenExpiredError) throw Errors.unauthorized('Access token expired', 'TOKEN_EXPIRED');
      throw Errors.unauthorized('Invalid access token', 'INVALID_TOKEN');
    }
  },

  generateRefreshToken(): { raw: string; hash: string } {
    const raw = randomBytes(48).toString('base64url');
    return { raw, hash: tokenService.hashRefreshToken(raw) };
  },

  hashRefreshToken(raw: string): string {
    return createHash('sha256').update(raw).digest('hex');
  },

  generateCsrfToken(): string {
    return randomBytes(24).toString('base64url');
  },
};
