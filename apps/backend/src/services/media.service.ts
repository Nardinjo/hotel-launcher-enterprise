import { createHash } from 'node:crypto';
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp, { type Sharp } from 'sharp';
import { WALLPAPER_SIZE } from '@hle/shared';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { Errors } from '../utils/errors.js';

export const MEDIA_ROOT = path.resolve(env.MEDIA_DIR);
export const LOGO_MAX_BYTES = 5 * 1024 * 1024;
export const IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

/** Logos are shown on 1080p TVs; this keeps them sharp without shipping camera-sized files. */
const LOGO_MAX_WIDTH = 1200;
const LOGO_MAX_HEIGHT = 600;
const APP_ICON_SIZE = 256;

export class MediaService {
  constructor(private readonly root = MEDIA_ROOT) {}

  /**
   * Decodes an uploaded image (rejecting anything that is not a real PNG, JPEG or WebP), applies
   * `transform` and stores the result in `dir` under a name derived from its content, so URLs can
   * be cached forever. Returns the file name.
   */
  private async storeImage(
    input: Buffer,
    opts: { field: string; maxPixels: number; dir: string; prefix: string; ext: 'png' | 'jpg'; transform: (image: Sharp) => Sharp },
  ): Promise<string> {
    let out: Buffer;
    try {
      const image = sharp(input, { limitInputPixels: opts.maxPixels, failOn: 'error' });
      const meta = await image.metadata();
      if (!meta.format || !['png', 'jpeg', 'webp'].includes(meta.format)) throw new Error(`unsupported format ${meta.format}`);
      out = await opts.transform(image.rotate()).toBuffer();
    } catch (err) {
      logger.debug({ err, field: opts.field }, 'Rejected image upload');
      throw Errors.validation([{ path: opts.field, message: 'The file is not a valid PNG, JPEG or WebP image' }]);
    }
    const file = `${opts.prefix}-${createHash('sha256').update(out).digest('hex').slice(0, 16)}.${opts.ext}`;
    await mkdir(opts.dir, { recursive: true });
    await writeFile(path.join(opts.dir, file), out);
    return file;
  }

  /** A hotel logo: metadata stripped, fitted inside 1200x600, stored as PNG. */
  saveHotelLogo(hotelId: string, input: Buffer): Promise<string> {
    return this.storeImage(input, {
      field: 'logo', maxPixels: 40_000_000, dir: this.hotelDir(hotelId), prefix: 'logo', ext: 'png',
      transform: (i) => i.resize({ width: LOGO_MAX_WIDTH, height: LOGO_MAX_HEIGHT, fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 9 }),
    });
  }

  /** A wallpaper at TV resolution: cropped to fill 1920x1080 around the most interesting area, progressive JPEG. */
  saveThemeWallpaper(themeId: string, input: Buffer): Promise<string> {
    return this.storeImage(input, {
      field: 'wallpaper', maxPixels: 100_000_000, dir: this.themeDir(themeId), prefix: 'wallpaper', ext: 'jpg',
      transform: (i) => i
        .resize({ ...WALLPAPER_SIZE, fit: 'cover', position: sharp.strategy.attention })
        .flatten({ background: '#000000' })
        .jpeg({ quality: 84, progressive: true, mozjpeg: true }),
    });
  }

  /** An app icon: fitted into a transparent 256x256 square, PNG. */
  saveAppIcon(appId: string, input: Buffer): Promise<string> {
    return this.storeImage(input, {
      field: 'icon', maxPixels: 40_000_000, dir: this.appDir(appId), prefix: 'icon', ext: 'png',
      transform: (i) => i.resize({ width: APP_ICON_SIZE, height: APP_ICON_SIZE, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png({ compressionLevel: 9 }),
    });
  }

  async removeAppFile(appId: string, file: string | null): Promise<void> {
    if (!file) return;
    await rm(path.join(this.appDir(appId), path.basename(file)), { force: true }).catch((err: unknown) => logger.warn({ err, appId, file }, 'Could not delete media file'));
  }

  async removeAppDir(appId: string): Promise<void> {
    await rm(this.appDir(appId), { recursive: true, force: true }).catch((err: unknown) => logger.warn({ err, appId }, 'Could not delete app media'));
  }

  /** Copies wallpaper files to another theme (used when a theme is created as a copy). */
  async copyThemeFiles(fromThemeId: string, toThemeId: string, files: string[]): Promise<void> {
    if (!files.length) return;
    const dir = this.themeDir(toThemeId);
    await mkdir(dir, { recursive: true });
    for (const f of files) await copyFile(path.join(this.themeDir(fromThemeId), path.basename(f)), path.join(dir, path.basename(f)));
  }

  async removeThemeFile(themeId: string, file: string): Promise<void> {
    await rm(path.join(this.themeDir(themeId), path.basename(file)), { force: true }).catch((err: unknown) => logger.warn({ err, themeId, file }, 'Could not delete media file'));
  }

  async removeThemeDir(themeId: string): Promise<void> {
    await rm(this.themeDir(themeId), { recursive: true, force: true }).catch((err: unknown) => logger.warn({ err, themeId }, 'Could not delete theme media'));
  }

  async removeHotelFile(hotelId: string, file: string | null): Promise<void> {
    if (!file) return;
    await rm(path.join(this.hotelDir(hotelId), path.basename(file)), { force: true }).catch((err: unknown) => logger.warn({ err, hotelId, file }, 'Could not delete media file'));
  }

  async removeHotelDir(hotelId: string): Promise<void> {
    await rm(this.hotelDir(hotelId), { recursive: true, force: true }).catch((err: unknown) => logger.warn({ err, hotelId }, 'Could not delete hotel media'));
  }

  private appDir(appId: string): string {
    return path.join(this.root, 'apps', path.basename(appId));
  }

  private themeDir(themeId: string): string {
    return path.join(this.root, 'themes', path.basename(themeId));
  }

  private hotelDir(hotelId: string): string {
    return path.join(this.root, 'hotels', path.basename(hotelId));
  }
}

export const mediaService = new MediaService();
