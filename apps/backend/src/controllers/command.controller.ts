import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  ANDROID_PACKAGE_PATTERN,
  COMMAND_MAX_TARGETS,
  COMMAND_STATUSES,
  COMMAND_TTL_MAX_MINUTES,
  COMMAND_TYPES,
  DEVICE_TAG_PATTERN,
  isPrivateIpv4,
  type CommandType,
} from '@hle/shared';
import { commandService } from '../services/command.service.js';
import { pageQuerySchema } from '../utils/pagination.js';
import { parse } from '../utils/validation.js';
import { actorOf } from './user.controller.js';

const none = z.object({}).strict();
const packageName = z.string().trim().max(255).regex(ANDROID_PACKAGE_PATTERN, 'Use an Android package name such as com.netflix.ninja');

/** Payload rules per command type. */
const PAYLOADS: Record<CommandType, z.ZodType<Record<string, unknown>>> = {
  reload_config: none,
  go_home: none,
  set_volume: z.object({ level: z.number().int().min(0).max(100) }).strict(),
  mute: none,
  unmute: none,
  launch_app: z.object({ packageName }).strict(),
  screen_off: none,
  screen_on: none,
  reboot: none,
  clear_app_data: z.object({ packageName }).strict(),
  allow_self_updates: none,
  lan_scan: none,
  lan_install: z.object({ ip: z.string().trim().refine(isPrivateIpv4, 'Use an address on the hotel network, such as 192.168.1.101') }).strict(),
};

const target = z.union([
  z.object({ deviceIds: z.array(z.uuid()).min(1).max(COMMAND_MAX_TARGETS) }).strict(),
  z.object({ hotelId: z.uuid(), tag: z.string().regex(DEVICE_TAG_PATTERN).optional(), onlineOnly: z.boolean().optional() }).strict(),
]);

const createSchema = z
  .object({
    type: z.enum(COMMAND_TYPES),
    payload: z.record(z.string(), z.unknown()).default({}),
    target,
    ttlMinutes: z.number().int().min(1).max(COMMAND_TTL_MAX_MINUTES).optional(),
  })
  .strict()
  .transform((v, ctx) => {
    const payload = PAYLOADS[v.type].safeParse(v.payload);
    if (!payload.success) {
      for (const issue of payload.error.issues) ctx.addIssue({ code: 'custom', path: ['payload', ...issue.path.map(String)], message: issue.message });
      return z.NEVER;
    }
    return { ...v, payload: payload.data };
  });

const idSchema = z.object({ id: z.uuid() });
const listSchema = pageQuerySchema.extend({ hotelId: z.uuid().optional() });
const batchDevicesSchema = pageQuerySchema.extend({ status: z.enum(COMMAND_STATUSES).optional() });

export const commandController = {
  async create(req: Request, res: Response) {
    res.status(201).json(await commandService.create(actorOf(req), parse(createSchema, req.body)));
  },
  async list(req: Request, res: Response) {
    const q = parse(listSchema, req.query);
    res.json(await commandService.listBatches(actorOf(req).hotelScope, { hotelId: q.hotelId }, q));
  },
  async get(req: Request, res: Response) {
    res.json(await commandService.getBatch(actorOf(req).hotelScope, parse(idSchema, req.params).id));
  },
  async devices(req: Request, res: Response) {
    const q = parse(batchDevicesSchema, req.query);
    res.json(await commandService.listBatchCommands(actorOf(req).hotelScope, parse(idSchema, req.params).id, q.status, q));
  },
  async cancel(req: Request, res: Response) {
    res.json(await commandService.cancel(actorOf(req), parse(idSchema, req.params).id));
  },
  async forDevice(req: Request, res: Response) {
    res.json(await commandService.listForDevice(actorOf(req).hotelScope, parse(idSchema, req.params).id, parse(pageQuerySchema, req.query)));
  },
};
