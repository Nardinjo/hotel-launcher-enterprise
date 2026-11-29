import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import type { RequestHandler } from 'express';
import sharp from 'sharp';
import { IMAGE_VARIANT_WIDTHS } from '@hle/shared';
import { logger } from '../config/logger.js';

/** Resized copies live here, inside the media folder; dot folders are never served directly. */
const VARIANT_DIR = '.variants';
const RESIZABLE = /\.(jpe?g|png|webp)$/i;
const ONE_YEAR = 'public, max-age=31536000, immutable';

/**
 * Smaller copies of uploaded images for the web admin: `/media/<file>?w=480` answers with the image
 * at most 480 pixels wide, as WebP when the browser takes it. Only the widths in
 * IMAGE_VARIANT_WIDTHS are made, each once, then served from disk; uploads are content-addressed,
 * so copies never go stale. TVs keep fetching the full-size files.
 */
export function imageVariants(root: string): RequestHandler {
  const making = new Map<string, Promise<void>>();
  return async (req, res, next) => {
    const width = Number(req.query.w);
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !req.query.w || !RESIZABLE.test(req.path)) return next();
    if (!(IMAGE_VARIANT_WIDTHS as readonly number[]).includes(width)) return next();
    let rel: string;
    try {
      rel = decodeURIComponent(req.path).replace(/^\/+/, '');
    } catch {
      return next();
    }
    const source = path.resolve(root, rel);
    if (!source.startsWith(path.resolve(root) + path.sep) || rel.split('/').some((p) => p.startsWith('.'))) return next();
    try {
      await stat(source);
    } catch {
      return next();
    }
    const webp = req.accepts(['image/webp', 'image/*']) === 'image/webp';
    const ext = webp ? 'webp' : path.extname(source).toLowerCase() === '.png' ? 'png' : 'jpg';
    const target = variantPath(root, rel, width, ext);
    try {
      await stat(target);
    } catch {
      let job = making.get(target);
      if (!job) {
        job = makeVariant(source, target, width, ext).finally(() => making.delete(target));
        making.set(target, job);
      }
      try {
        await job;
      } catch (err) {
        logger.warn({ err, file: rel }, 'Could not make a smaller copy of an image');
        return next();
      }
    }
    res.setHeader('Cache-Control', ONE_YEAR);
    res.setHeader('Vary', 'Accept');
    res.sendFile(target, { dotfiles: 'allow' }, (err) => {
      if (err && !res.headersSent) next(err);
    });
  };
}

/** A copy sits at the same path as its image under the variants folder, so a removed image's copies can be found. */
const variantPath = (root: string, rel: string, width: number, ext: string) => path.join(root, VARIANT_DIR, `${rel}@${width}.${ext}`);
const VARIANT_NAME = /^(.+)@\d+\.(webp|png|jpg)$/;

/** Deletes copies whose image is gone (asset, theme, hotel or app deleted). Returns how many. */
export async function pruneImageVariants(root: string): Promise<number> {
  const base = path.join(root, VARIANT_DIR);
  let removed = 0;
  let entries: { name: string; parentPath: string; isFile: () => boolean }[];
  try {
    entries = (await readdir(base, { recursive: true, withFileTypes: true })) as typeof entries;
  } catch {
    return 0;
  }
  for (const e of entries) {
    if (!e.isFile()) continue;
    const match = VARIANT_NAME.exec(e.name);
    const source = match ? path.join(root, path.relative(base, e.parentPath), match[1]!) : null;
    const exists = source ? await stat(source).then(() => true, () => false) : false;
    if (!exists) {
      await rm(path.join(e.parentPath, e.name), { force: true });
      removed++;
    }
  }
  return removed;
}

async function makeVariant(source: string, target: string, width: number, ext: 'webp' | 'png' | 'jpg'): Promise<void> {
  await mkdir(path.dirname(target), { recursive: true });
  const image = sharp(source, { failOn: 'error' }).rotate().resize({ width, withoutEnlargement: true });
  const encoded = ext === 'webp' ? image.webp({ quality: 78 }) : ext === 'png' ? image.png({ compressionLevel: 9 }) : image.jpeg({ quality: 80, mozjpeg: true });
  const tmp = `${target}.${process.pid}.tmp`;
  await encoded.toFile(tmp);
  await rename(tmp, target);
}
