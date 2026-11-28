import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { ApkError, readApk, type ApkInfo } from '../utils/apk.js';
import { Errors } from '../utils/errors.js';

export const APP_STORAGE_ROOT = path.resolve(env.APP_STORAGE_DIR);
/** Uploads land here first; the service moves accepted APKs into place and deletes the rest. */
export const APK_UPLOAD_DIR = path.join(APP_STORAGE_ROOT, 'incoming');

/** APK files, stored per app by content hash so identical uploads share one file. */
export const appStorage = {
  apkPath: (appId: string, sha256: string) => path.join(APP_STORAGE_ROOT, appId, `${sha256}.apk`),

  async sha256(file: string): Promise<{ sha256: string; size: number }> {
    const hash = createHash('sha256');
    await new Promise<void>((resolve, reject) => {
      createReadStream(file).on('data', (c) => hash.update(c)).on('end', resolve).on('error', reject);
    });
    return { sha256: hash.digest('hex'), size: (await stat(file)).size };
  },

  /** Reads an uploaded APK's manifest and checksum; a file that is not an APK is a 422 on `apk`. */
  async inspect(file: string): Promise<ApkInfo & { sha256: string; size: number }> {
    let info: ApkInfo;
    try {
      info = await readApk(file);
    } catch (err) {
      throw Errors.validation([{ path: 'apk', message: err instanceof ApkError ? err.message : 'The file could not be read as an Android app' }]);
    }
    return { ...info, ...(await this.sha256(file)) };
  },

  async keep(tmpFile: string, appId: string, sha256: string): Promise<void> {
    const target = this.apkPath(appId, sha256);
    await mkdir(path.dirname(target), { recursive: true });
    await rename(tmpFile, target);
  },

  async discard(file: string | undefined): Promise<void> {
    if (file) await rm(file, { force: true });
  },

  async removeRelease(appId: string, sha256: string): Promise<void> {
    await rm(this.apkPath(appId, sha256), { force: true });
  },

  async removeApp(appId: string): Promise<void> {
    await rm(path.join(APP_STORAGE_ROOT, appId), { recursive: true, force: true });
  },
};
