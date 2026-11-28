import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { ApiErrorBody } from '@hle/shared';
import { logger } from '../config/logger.js';
import { AppError, Errors } from '../utils/errors.js';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError(404, 'ROUTE_NOT_FOUND', `No route for ${req.method} ${req.path}`));
};

function isDbUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string };
  return e?.code === 'SQLITE_CONSTRAINT_UNIQUE' || e?.code === 'SQLITE_CONSTRAINT_PRIMARYKEY' || e?.code === '23505';
}

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  let appError: AppError;
  if (err instanceof AppError) appError = err;
  else if (isDbUniqueViolation(err)) appError = Errors.conflict('A record with the same unique value already exists');
  else if ((err as { type?: string })?.type === 'entity.parse.failed') appError = Errors.badRequest('Malformed JSON body');
  else if ((err as { type?: string })?.type === 'entity.too.large') appError = new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
  else {
    logger.error({ err, requestId: req.requestId }, 'Unhandled error');
    appError = new AppError(500, 'INTERNAL_ERROR', 'An unexpected error occurred');
  }
  if (appError.status >= 500) logger.error({ err, requestId: req.requestId }, appError.message);

  const body: ApiErrorBody = {
    error: { code: appError.code, message: appError.message, requestId: req.requestId, ...(appError.details !== undefined ? { details: appError.details } : {}) },
  };
  res.status(appError.status).json(body);
};
