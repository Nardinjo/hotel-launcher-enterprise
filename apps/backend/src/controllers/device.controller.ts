import { sendRevalidatable } from '../utils/http-cache.js';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { DEVICE_HISTORY_MAX_HOURS, DEVICE_MAX_TAGS, DEVICE_TAG_PATTERN } from '@hle/shared';
import { DEVICE_SORT_COLUMNS } from '../repositories/device.repository.js';
import { deviceService } from '../services/device.service.js';
import { listQuerySchema } from '../utils/pagination.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const sortKeys = Object.keys(DEVICE_SORT_COLUMNS) as [keyof typeof DEVICE_SORT_COLUMNS, ...(keyof typeof DEVICE_SORT_COLUMNS)[]];
const idSchema = z.object({ id: z.uuid() });

const tag = z.string().trim().toLowerCase().regex(DEVICE_TAG_PATTERN, 'Tags use lower-case letters, digits and dashes (up to 40)');
const filterFields = {
  status: z.enum(['online', 'offline', 'warning']).optional(),
  hotelId: z.uuid().optional(),
  roomId: z.uuid().optional(),
  unassigned: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  tag: tag.optional(),
  manufacturer: z.string().max(80).optional(),
  model: z.string().max(120).optional(),
  launcherVersion: z.string().max(32).optional(),
  androidVersion: z.string().max(32).optional(),
};
const listSchema = listQuerySchema(sortKeys, 'name').extend(filterFields);
const exportSchema = z.object({ ...filterFields, search: z.string().trim().max(200).optional() });
const historySchema = z.object({ hours: z.coerce.number().int().min(1).max(DEVICE_HISTORY_MAX_HOURS).default(24) });
const facetsSchema = z.object({ hotelId: z.uuid().optional() });
const tagsSchema = z.object({ tags: z.array(tag).max(DEVICE_MAX_TAGS) }).strict();
const bulkTagsSchema = z
  .object({ deviceIds: z.array(z.uuid()).min(1).max(1000), add: z.array(tag).max(DEVICE_MAX_TAGS).optional(), remove: z.array(tag).max(100).optional() })
  .strict()
  .refine((v) => (v.add?.length ?? 0) + (v.remove?.length ?? 0) > 0, { message: 'Add or remove at least one tag', path: ['add'] });
const replaceSchema = z.object({ replacementId: z.uuid() }).strict();

const updateSchema = z.object({ name: z.string().trim().min(1).max(120).optional(), roomId: z.uuid().nullable().optional() }).strict();

const text = (max: number) => z.string().trim().max(max).optional();
export const registrationSchema = z.object({
  enrollmentCode: z.string().trim().min(6).max(32),
  hardwareId: z.string().trim().min(8).max(128),
  serial: text(128),
  macAddress: z.string().trim().regex(/^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$/).optional().or(z.literal('')),
  manufacturer: text(80),
  model: text(120),
  androidVersion: text(32),
  sdkInt: z.number().int().min(0).max(1000).optional(),
  launcherVersion: text(32),
  launcherVersionCode: z.number().int().min(0).max(2_147_483_647).optional(),
});

export const deviceController = {
  async config(req: Request, res: Response) {
    sendRevalidatable(req, res, await deviceService.config(req.deviceId!, req.device), ['generatedAt']);
  },
  async register(req: Request, res: Response) {
    res.status(201).json(await deviceService.register(parse(registrationSchema, req.body), req.ctx));
  },
  async list(req: Request, res: Response) {
    const q = parse(listSchema, req.query);
    const { page, pageSize, sort, order, ...filter } = q;
    res.json(await deviceService.list(actorOf(req).hotelScope, filter, { page, pageSize }, sort, order));
  },
  async get(req: Request, res: Response) {
    res.json(await deviceService.get(actorOf(req).hotelScope, parse(idSchema, req.params).id));
  },
  async update(req: Request, res: Response) {
    res.json(await deviceService.update(actorOf(req), parse(idSchema, req.params).id, parse(updateSchema, req.body)));
  },
  async history(req: Request, res: Response) {
    res.json(await deviceService.history(actorOf(req).hotelScope, parse(idSchema, req.params).id, parse(historySchema, req.query).hours));
  },
  async facets(req: Request, res: Response) {
    res.json(await deviceService.facets(actorOf(req).hotelScope, parse(facetsSchema, req.query).hotelId));
  },
  async exportCsv(req: Request, res: Response) {
    const csv = await deviceService.exportCsv(actorOf(req).hotelScope, parse(exportSchema, req.query));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="tvs-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send('\uFEFF' + csv);
  },
  async setTags(req: Request, res: Response) {
    res.json(await deviceService.setTags(actorOf(req), parse(idSchema, req.params).id, parse(tagsSchema, req.body).tags));
  },
  async bulkTags(req: Request, res: Response) {
    res.json(await deviceService.bulkTags(actorOf(req), parse(bulkTagsSchema, req.body)));
  },
  async replace(req: Request, res: Response) {
    res.json(await deviceService.replace(actorOf(req), parse(idSchema, req.params).id, parse(replaceSchema, req.body).replacementId));
  },
  async remove(req: Request, res: Response) {
    await deviceService.delete(actorOf(req), parse(idSchema, req.params).id);
    res.status(204).end();
  },
};
