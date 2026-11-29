import { createHash } from 'node:crypto';
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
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

export class MediaService {
  constructor(private readonly root = MEDIA_ROOT) {}

  /**
   * Validates and normalises an uploaded logo: decodes it (rejecting anything that is not a real
   * image), applies EXIF rotation, strips metadata, fits it inside 1200x600 and stores a PNG whose
   * name is derived from its content, so URLs can be cached forever.
   */
  async saveHotelLogo(hotelId: string, input: Buffer): Promise<string> {
    let png: Buffer;
    try {
      const image = sharp(input, { limitInputPixels: 40_000_000, failOn: 'error' });
      const meta = await image.metadata();
      if (!meta.format || !['png', 'jpeg', 'webp'].includes(meta.format)) throw new Error(`unsupported format ${meta.format}`);
      png = await image
        .rotate()
        .resize({ width: LOGO_MAX_WIDTH, height: LOGO_MAX_HEIGHT, fit: 'inside', withoutEnlargement: true })
        .png({ compressionLevel: 9 })
        .toBuffer();
    } catch (err) {
      logger.debug({ err }, 'Rejected logo upload');
      throw Errors.validation([{ path: 'logo', message: 'The file is not a valid PNG, JPEG or WebP image' }]);
    }
    const file = `logo-${createHash('sha256').update(png).digest('hex').slice(0, 16)}.png`;
    const dir = this.hotelDir(hotelId);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, file), png);
    return file;
  }

  /**
   * Validates an uploaded wallpaper and stores it at TV resolution: EXIF rotation applied, metadata
   * stripped, cropped to fill 1920x1080 around the most interesting area, saved as a progressive JPEG
   * named after its content.
   */
  async saveThemeWallpaper(themeId: string, input: Buffer): Promise<string> {
    let jpeg: Buffer;
    try {
      const image = sharp(input, { limitInputPixels: 100_000_000, failOn: 'error' });
      const meta = await image.metadata();
      if (!meta.format || !['png', 'jpeg', 'webp'].includes(meta.format)) throw new Error(`unsupported format ${meta.format}`);
      jpeg = await image
        .rotate()
        .resize({ ...WALLPAPER_SIZE, fit: 'cover', position: sharp.strategy.attention })
        .flatten({ background: '#000000' })
        .jpeg({ quality: 84, progressive: true, mozjpeg: true })
        .toBuffer();
    } catch (err) {
      logger.debug({ err }, 'Rejected wallpaper upload');
      throw Errors.validation([{ path: 'wallpaper', message: 'The file is not a valid PNG, JPEG or WebP image' }]);
    }
    const file = `wallpaper-${createHash('sha256').update(jpeg).digest('hex').slice(0, 16)}.jpg`;
    const dir = this.themeDir(themeId);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, file), jpeg);
    return file;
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

  private themeDir(themeId: string): string {
    return path.join(this.root, 'themes', path.basename(themeId));
  }

  private hotelDir(hotelId: string): string {
    return path.join(this.root, 'hotels', path.basename(hotelId));
  }
}

export const mediaService = new MediaService();
