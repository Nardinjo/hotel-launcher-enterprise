import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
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

  async removeHotelFile(hotelId: string, file: string | null): Promise<void> {
    if (!file) return;
    await rm(path.join(this.hotelDir(hotelId), path.basename(file)), { force: true }).catch((err: unknown) => logger.warn({ err, hotelId, file }, 'Could not delete media file'));
  }

  async removeHotelDir(hotelId: string): Promise<void> {
    await rm(this.hotelDir(hotelId), { recursive: true, force: true }).catch((err: unknown) => logger.warn({ err, hotelId }, 'Could not delete hotel media'));
  }

  private hotelDir(hotelId: string): string {
    return path.join(this.root, 'hotels', path.basename(hotelId));
  }
}

export const mediaService = new MediaService();
