import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  DEVICE_TAG_PATTERN,
  IDLE_MINUTES,
  MEDIA_KINDS,
  MEDIA_PLACEMENTS,
  PLAYLIST_MAX_ITEMS,
  SLIDE_SECONDS,
} from '@hle/shared';
import { mediaLibraryService } from '../services/media-library.service.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const name = (max: number) => z.string().trim().min(1, 'Enter a name').max(max);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time such as 08:30');
const date = z.iso.date('Use a date such as 2026-12-24').nullable();
const tag = z.string().trim().toLowerCase().regex(DEVICE_TAG_PATTERN, 'Tags use lower-case letters, digits and dashes (up to 40)');

const assetsQuery = z.object({ kind: z.enum(MEDIA_KINDS).optional(), search: z.string().trim().max(100).optional() });
const uploadSchema = z.object({ name: z.string().trim().max(200).optional() });
const renameSchema = z.object({ name: name(200) }).strict();
const playlistSchema = z.object({
  name: name(120),
  items: z.array(z.object({ assetId: z.uuid(), durationSeconds: z.number().int().min(SLIDE_SECONDS.min).max(SLIDE_SECONDS.max) }).strict()).max(PLAYLIST_MAX_ITEMS),
}).strict();
const scheduleSchema = z.object({
  name: name(120),
  hotelId: z.uuid(),
  playlistId: z.uuid(),
  placement: z.enum(MEDIA_PLACEMENTS),
  tags: z.array(tag).max(20),
  startDate: date,
  endDate: date,
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1, 'Pick at least one day').max(7),
  startTime: time,
  endTime: time,
  idleMinutes: z.number().int().min(IDLE_MINUTES.min).max(IDLE_MINUTES.max),
  priority: z.number().int().min(0).max(100),
  enabled: z.boolean(),
}).strict();
const schedulesQuery = z.object({ hotelId: z.uuid().optional(), playlistId: z.uuid().optional() });
const idParam = z.object({ id: z.uuid() });

export const mediaController = {
  async listAssets(req: Request, res: Response) {
    res.json(await mediaLibraryService.listAssets(parse(assetsQuery, req.query)));
  },
  async upload(req: Request, res: Response) {
    const { name: given } = parse(uploadSchema, req.body ?? {});
    res.status(201).json(await mediaLibraryService.upload(actorOf(req), req.file!, given));
  },
  async getAsset(req: Request, res: Response) {
    res.json(await mediaLibraryService.getAsset(parse(idParam, req.params).id));
  },
  async renameAsset(req: Request, res: Response) {
    res.json(await mediaLibraryService.renameAsset(actorOf(req), parse(idParam, req.params).id, parse(renameSchema, req.body).name));
  },
  async deleteAsset(req: Request, res: Response) {
    await mediaLibraryService.deleteAsset(actorOf(req), parse(idParam, req.params).id);
    res.status(204).end();
  },

  async listPlaylists(req: Request, res: Response) {
    res.json(await mediaLibraryService.listPlaylists(actorOf(req).hotelScope));
  },
  async getPlaylist(req: Request, res: Response) {
    res.json(await mediaLibraryService.getPlaylist(actorOf(req).hotelScope, parse(idParam, req.params).id));
  },
  async createPlaylist(req: Request, res: Response) {
    res.status(201).json(await mediaLibraryService.createPlaylist(actorOf(req), parse(playlistSchema, req.body)));
  },
  async updatePlaylist(req: Request, res: Response) {
    res.json(await mediaLibraryService.updatePlaylist(actorOf(req), parse(idParam, req.params).id, parse(playlistSchema, req.body)));
  },
  async deletePlaylist(req: Request, res: Response) {
    await mediaLibraryService.deletePlaylist(actorOf(req), parse(idParam, req.params).id);
    res.status(204).end();
  },

  async listSchedules(req: Request, res: Response) {
    res.json(await mediaLibraryService.listSchedules(actorOf(req).hotelScope, parse(schedulesQuery, req.query)));
  },
  async getSchedule(req: Request, res: Response) {
    res.json(await mediaLibraryService.getSchedule(actorOf(req).hotelScope, parse(idParam, req.params).id));
  },
  async createSchedule(req: Request, res: Response) {
    res.status(201).json(await mediaLibraryService.createSchedule(actorOf(req), parse(scheduleSchema, req.body)));
  },
  async updateSchedule(req: Request, res: Response) {
    res.json(await mediaLibraryService.updateSchedule(actorOf(req), parse(idParam, req.params).id, parse(scheduleSchema, req.body)));
  },
  async deleteSchedule(req: Request, res: Response) {
    await mediaLibraryService.deleteSchedule(actorOf(req), parse(idParam, req.params).id);
    res.status(204).end();
  },
};
