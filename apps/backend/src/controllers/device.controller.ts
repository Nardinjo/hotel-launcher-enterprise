import type { Request, Response } from 'express';
import { z } from 'zod';
import { DEVICE_SORT_COLUMNS } from '../repositories/device.repository.js';
import { deviceService } from '../services/device.service.js';
import { listQuerySchema } from '../utils/pagination.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const sortKeys = Object.keys(DEVICE_SORT_COLUMNS) as [keyof typeof DEVICE_SORT_COLUMNS, ...(keyof typeof DEVICE_SORT_COLUMNS)[]];
const idSchema = z.object({ id: z.uuid() });

const listSchema = listQuerySchema(sortKeys, 'name').extend({
  status: z.enum(['online', 'offline', 'warning']).optional(),
  hotelId: z.uuid().optional(),
  roomId: z.uuid().optional(),
  unassigned: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});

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
});

export const deviceController = {
  async config(req: Request, res: Response) {
    res.json(await deviceService.config(req.deviceId!));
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
  async remove(req: Request, res: Response) {
    await deviceService.delete(actorOf(req), parse(idSchema, req.params).id);
    res.status(204).end();
  },
};
