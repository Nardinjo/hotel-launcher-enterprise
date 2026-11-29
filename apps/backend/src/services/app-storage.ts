import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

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
