import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  CLOCK_FORMATS,
  HEX_COLOR_PATTERN,
  OVERLAY_MAX_PERCENT,
  SLIDESHOW_MAX_SECONDS,
  SLIDESHOW_MIN_SECONDS,
  THEME_FONTS,
  THEME_LAYOUTS,
  THEME_WALLPAPER_MAX,
} from '@hle/shared';
import { themeService } from '../services/theme.service.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const color = z.string().regex(HEX_COLOR_PATTERN, 'Use a colour like #1A2B3C').transform((c) => c.toUpperCase());
const wallpaperFile = z.string().regex(/^wallpaper-[0-9a-f]{16}\.jpg$/, 'Unknown wallpaper');

const draftSchema = z
  .object({
    backgroundColor: color,
    textColor: color,
    accentColor: color.nullable(),
    overlayPercent: z.number().int().min(0).max(OVERLAY_MAX_PERCENT),
    font: z.enum(THEME_FONTS),
    layout: z.enum(THEME_LAYOUTS),
    clockFormat: z.enum(CLOCK_FORMATS),
    showClock: z.boolean(),
    showRoomNumber: z.boolean(),
    showWifi: z.boolean(),
    showCheckout: z.boolean(),
    wallpapers: z.array(wallpaperFile).max(THEME_WALLPAPER_MAX),
    slideshowSeconds: z.number().int().refine((s) => s === 0 || (s >= SLIDESHOW_MIN_SECONDS && s <= SLIDESHOW_MAX_SECONDS), `Use 0 or ${SLIDESHOW_MIN_SECONDS}–${SLIDESHOW_MAX_SECONDS} seconds`),
  })
  .strict()
  .partial();

const name = z.string().trim().min(1, 'Enter a name').max(120);
const description = z.string().trim().max(500);
const createSchema = z.object({ name, description: description.optional(), copyFromId: z.uuid().optional() }).strict();
const updateSchema = z.object({ name: name.optional(), description: description.optional(), draft: draftSchema.optional() }).strict();
const noteSchema = z.object({ note: z.string().trim().max(500).default('') }).strict();
const hotelsSchema = z.object({ hotelIds: z.array(z.uuid()).max(1000) }).strict();
const idParam = z.object({ id: z.uuid() });
const versionParam = z.object({ id: z.uuid(), version: z.coerce.number().int().min(1) });

export const themeController = {
  async list(req: Request, res: Response) {
    res.json(await themeService.list(actorOf(req).hotelScope));
  },
  async get(req: Request, res: Response) {
    res.json(await themeService.get(actorOf(req).hotelScope, parse(idParam, req.params).id));
  },
  async create(req: Request, res: Response) {
    res.status(201).json(await themeService.create(actorOf(req), parse(createSchema, req.body)));
  },
  async update(req: Request, res: Response) {
    res.json(await themeService.update(actorOf(req), parse(idParam, req.params).id, parse(updateSchema, req.body)));
  },
  async remove(req: Request, res: Response) {
    await themeService.delete(actorOf(req), parse(idParam, req.params).id);
    res.status(204).end();
  },
  async uploadWallpaper(req: Request, res: Response) {
    res.json(await themeService.addWallpaper(actorOf(req), parse(idParam, req.params).id, req.file!.buffer));
  },
  async publish(req: Request, res: Response) {
    res.json(await themeService.publish(actorOf(req), parse(idParam, req.params).id, parse(noteSchema, req.body ?? {}).note));
  },
  async discard(req: Request, res: Response) {
    res.json(await themeService.discard(actorOf(req), parse(idParam, req.params).id));
  },
  async versions(req: Request, res: Response) {
    res.json(await themeService.versions(parse(idParam, req.params).id));
  },
  async restore(req: Request, res: Response) {
    const p = parse(versionParam, req.params);
    res.json(await themeService.restore(actorOf(req), p.id, p.version, parse(noteSchema, req.body ?? {}).note));
  },
  async setHotels(req: Request, res: Response) {
    res.json(await themeService.setHotels(actorOf(req), parse(idParam, req.params).id, parse(hotelsSchema, req.body).hotelIds));
  },
};
