import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { API_PREFIX } from '@hle/shared';
import { corsOrigins, env, httpsEnforced } from './config/env.js';
import { logger } from './config/logger.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';
import { failureLimiter, publicLimiter } from './middleware/rate-limit.js';
import { welcomeController } from './controllers/welcome.controller.js';
import { requestContext } from './middleware/request-context.js';
import { requireHttps, requireJsonBodies } from './middleware/transport.js';
import { apiRouter } from './routes/index.js';
import { imageVariants } from './middleware/image-variants.js';
import { MEDIA_ROOT } from './services/media.service.js';
import { httpMetrics } from './monitoring/metrics.js';

export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);

  app.use(requestContext);
  app.use(httpMetrics);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => (req as express.Request).requestId,
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
      autoLogging: { ignore: (req) => req.url?.startsWith(`${API_PREFIX}/health`) ?? false },
    }),
  );
  app.use(requireHttps);
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: 'same-site' },
      // Browsers keep to HTTPS for a year once they have seen this over HTTPS.
      strictTransportSecurity: httpsEnforced() ? { maxAge: 31_536_000, includeSubDomains: true } : false,
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || corsOrigins.includes(origin)),
      credentials: true,
      exposedHeaders: ['X-Request-Id', 'Content-Disposition'],
      maxAge: 600,
    }),
  );
  app.use(compression());
  app.use(requireJsonBodies);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  // Uploaded media is public and content-addressed (file names change with content), so it can be cached forever.
  app.use('/media', imageVariants(MEDIA_ROOT));
  app.use(
    '/media',
    express.static(MEDIA_ROOT, { immutable: true, maxAge: '365d', index: false, dotfiles: 'deny', fallthrough: true, redirect: false }),
  );
  app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // The web welcome page for Samsung and LG hotel TVs (no sign-in: the secret key in the address is the access).
  app.get('/tv/:key', publicLimiter, welcomeController.webPage);
  app.use(API_PREFIX, failureLimiter, apiRouter);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
