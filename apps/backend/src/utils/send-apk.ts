import type { NextFunction, Response } from 'express';
import { Errors } from './errors.js';

/** Streams a stored APK to a TV with its checksum, which the TV verifies before installing. */
export function sendApk(res: Response, next: NextFunction, file: { path: string; fileName: string; sha256: string }): void {
  res.sendFile(
    file.path,
    { headers: { 'Content-Type': 'application/vnd.android.package-archive', 'Content-Disposition': `attachment; filename="${file.fileName}"`, 'X-Checksum-Sha256': file.sha256 } },
    (err) => {
      if (err && !res.headersSent) next((err as NodeJS.ErrnoException).code === 'ENOENT' ? Errors.notFound('APK file') : err);
    },
  );
}
