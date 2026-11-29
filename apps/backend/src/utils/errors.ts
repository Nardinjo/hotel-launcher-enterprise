export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const Errors = {
  badRequest: (message: string, details?: unknown) => new AppError(400, 'BAD_REQUEST', message, details),
  validation: (details: unknown) => new AppError(422, 'VALIDATION_FAILED', 'Request validation failed', details),
  unauthorized: (message = 'Authentication required', code = 'UNAUTHORIZED') => new AppError(401, code, message),
  forbidden: (message = 'You do not have permission to perform this action', code = 'FORBIDDEN') => new AppError(403, code, message),
  notFound: (entity: string) => new AppError(404, 'NOT_FOUND', `${entity} not found`),
  conflict: (message: string, details?: unknown) => new AppError(409, 'CONFLICT', message, details),
  locked: (message: string) => new AppError(423, 'ACCOUNT_LOCKED', message),
  tooManyRequests: (message = 'Too many requests, try again later') => new AppError(429, 'RATE_LIMITED', message),
};
