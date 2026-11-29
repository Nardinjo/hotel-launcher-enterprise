import { mkdirSync } from 'node:fs';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { AppError } from '../utils/errors.js';

/**
 * Accepts one multipart file into memory, or into `options.diskDir` for large files (req.file.path;
 * the service moves or deletes it). Size and type are enforced while streaming, so an oversized
 * upload is cut off instead of buffered. Content is validated again by the service.
 */
export function singleFile(field: string, maxBytes: number, mimeTypes?: string[], options: { diskDir?: string } = {}): RequestHandler {
  if (options.diskDir) mkdirSync(options.diskDir, { recursive: true });
  const upload = multer({
    storage: options.diskDir ? multer.diskStorage({ destination: options.diskDir }) : multer.memoryStorage(),
    limits: { fileSize: maxBytes, files: 1, fields: 10, fieldSize: 1024 },
    fileFilter: (_req, file, cb) => {
      if (mimeTypes && !mimeTypes.includes(file.mimetype)) {
        cb(new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', `Unsupported file type ${file.mimetype}. Allowed: ${mimeTypes.join(', ')}`));
        return;
      }
      cb(null, true);
    },
  }).single(field);

  return (req: Request, res: Response, next: NextFunction) => {
    upload(req, res, (err: unknown) => {
      if (!err) {
        if (!req.file) return next(new AppError(422, 'VALIDATION_ERROR', `Attach a file in the "${field}" field`));
        return next();
      }
      if (err instanceof AppError) return next(err);
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') return next(new AppError(413, 'FILE_TOO_LARGE', `The file is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`));
        return next(new AppError(422, 'VALIDATION_ERROR', err.message));
      }
      next(err);
    });
  };
}
