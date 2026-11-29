import type { IncomingMessage } from 'node:http';
import type { TLSSocket } from 'node:tls';
import type { RequestHandler } from 'express';
import { API_PREFIX } from '@hle/shared';
import { env, httpsEnforced } from '../config/env.js';
import { AppError } from '../utils/errors.js';

/**
 * Whether a request reached us over HTTPS: directly, or through a trusted proxy that says so
 * (X-Forwarded-Proto, only believed when TRUST_PROXY is set).
 */
export function isSecureRequest(req: IncomingMessage): boolean {
  if ((req.socket as TLSSocket).encrypted) return true;
  if (env.TRUST_PROXY === 0) return false;
  const proto = req.headers['x-forwarded-proto'];
  const first = (Array.isArray(proto) ? proto[0] : proto)?.split(',')[0]?.trim().toLowerCase();
  return first === 'https';
}

/**
 * Prometheus scraping the API straight on the private network, where there is no TLS: no proxy
 * in between (a request through the public front door always carries X-Forwarded-For).
 */
function directScrape(req: IncomingMessage & { path: string }): boolean {
  return req.path === `${API_PREFIX}/metrics` && req.headers['x-forwarded-for'] === undefined && req.headers['x-forwarded-proto'] === undefined;
}

/**
 * With FORCE_HTTPS, page loads over HTTP are redirected and API calls refused, so passwords,
 * tokens and device secrets never travel in clear. Health checks stay open for load balancers,
 * and metrics for a Prometheus next to the API.
 */
export const requireHttps: RequestHandler = (req, res, next) => {
  if (!httpsEnforced() || isSecureRequest(req) || req.path.startsWith(`${API_PREFIX}/health`) || directScrape(req)) return next();
  if ((req.method === 'GET' || req.method === 'HEAD') && !req.path.startsWith(API_PREFIX)) {
    res.redirect(308, `https://${req.headers.host ?? ''}${req.originalUrl}`);
    return;
  }
  next(new AppError(403, 'HTTPS_REQUIRED', 'Use HTTPS to reach this server'));
};

const BODY_TYPES = ['application/json', 'multipart/form-data'];

/**
 * Requests that change something must send JSON (or a file upload). Browsers send forms and
 * text/plain across sites without asking, so refusing them shuts that door for good, whatever
 * else changes in the authentication.
 */
export const requireJsonBodies: RequestHandler = (req, _res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const hasBody = Number(req.headers['content-length'] ?? 0) > 0 || req.headers['transfer-encoding'] !== undefined;
  if (!hasBody) return next();
  const type = (req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
  if (BODY_TYPES.includes(type)) return next();
  next(new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send the request body as application/json'));
};
