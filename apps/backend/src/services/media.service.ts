import { createHash } from 'node:crypto';
import { copyFile, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp, { type OutputInfo, type Sharp } from 'sharp';
import { MEDIA_IMAGE_SIZE, WALLPAPER_SIZE } from '@hle/shared';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { Errors } from '../utils/errors.js';

export const MEDIA_ROOT = path.resolve(env.MEDIA_DIR);
export const LOGO_MAX_BYTES = 5 * 1024 * 1024;
export const IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
/** Library uploads land here first. Dot directories are never served by the /media route. */
export const MEDIA_UPLOAD_DIR = path.join(MEDIA_ROOT, '.incoming');
const LIBRARY_DIR = 'library';
const THUMBNAIL = { width: 320, height: 180 } as const;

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

  /**
   * A wallpaper at TV resolution: the whole picture, fitted inside 1920x1080 and never cropped or
   * enlarged, progressive JPEG. The TV shows it whole, over a soft blur of itself where its shape
   * differs from the screen's (the launcher's WallpaperLoader).
   */
  saveThemeWallpaper(themeId: string, input: Buffer): Promise<string> {
    return this.storeImage(input, {
      field: 'wallpaper', maxPixels: 100_000_000, dir: this.themeDir(themeId), prefix: 'wallpaper', ext: 'jpg',
      transform: (i) => i
        .resize({ ...WALLPAPER_SIZE, fit: 'inside', withoutEnlargement: true })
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

  /**
   * A library image for full-screen playback: fitted inside the TV's screen (never enlarged or
   * cropped), flattened onto black, JPEG; plus a 320x180 thumbnail. Returns the stored files.
   */
  async saveLibraryImage(input: Buffer): Promise<{ file: string; thumbnail: string; width: number; height: number; sizeBytes: number; sha256: string }> {
    const dir = path.join(this.root, LIBRARY_DIR);
    let main: { data: Buffer; info: OutputInfo };
    let thumb: Buffer;
    try {
      const image = sharp(input, { limitInputPixels: 150_000_000, failOn: 'error' });
      const meta = await image.metadata();
      if (!meta.format || !['png', 'jpeg', 'webp'].includes(meta.format)) throw new Error(`unsupported format ${meta.format}`);
      main = await image
        .rotate()
        .resize({ ...MEDIA_IMAGE_SIZE, fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#000000' })
        .jpeg({ quality: 86, progressive: true, mozjpeg: true })
        .toBuffer({ resolveWithObject: true });
      thumb = await sharp(main.data).resize({ ...THUMBNAIL, fit: 'cover', position: sharp.strategy.attention }).jpeg({ quality: 75 }).toBuffer();
    } catch (err) {
      logger.debug({ err }, 'Rejected library image');
      throw Errors.validation([{ path: 'file', message: 'The file is not a valid PNG, JPEG or WebP image' }]);
    }
    const sha256 = createHash('sha256').update(main.data).digest('hex');
    const file = `${sha256.slice(0, 32)}.jpg`;
    const thumbnail = `${sha256.slice(0, 32)}-thumb.jpg`;
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, file), main.data);
    await writeFile(path.join(dir, thumbnail), thumb);
    return { file, thumbnail, width: main.info.width, height: main.info.height, sizeBytes: main.data.length, sha256 };
  }

  /** Moves an uploaded video or music file into the library under a name derived from its content. */
  async keepLibraryFile(tmpFile: string, sha256: string, ext: 'mp4' | 'webm' | 'mp3' | 'm4a' | 'aac' | 'ogg'): Promise<string> {
    const dir = path.join(this.root, LIBRARY_DIR);
    await mkdir(dir, { recursive: true });
    const file = `${sha256.slice(0, 32)}.${ext}`;
    await rename(tmpFile, path.join(dir, file));
    return file;
  }

  /** Removes library files no asset uses any more. */
  async removeLibraryFiles(files: (string | null)[]): Promise<void> {
    for (const f of files) {
      if (f) await rm(path.join(this.root, LIBRARY_DIR, path.basename(f)), { force: true }).catch((err: unknown) => logger.warn({ err, file: f }, 'Could not delete media file'));
    }
  }

  libraryUrl(file: string): string {
    return `/media/${LIBRARY_DIR}/${file}`;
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
